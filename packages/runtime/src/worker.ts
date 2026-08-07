import {
  RelayFailure,
  classifyFailure,
  computeBackoffMs,
  modelForAttempt,
  noopLogger,
  serializeFailure,
  shouldRetry,
  type AnyTask,
  type GenerateObjectInput,
  type GenerateTextInput,
  type Logger,
  type ModelResult,
  type RelayFailureShape,
  type TokenUsage,
} from "@relay-ai/core";
import { noopTelemetry, type RelaySpan, type RelayTelemetry } from "@relay-ai/telemetry";
import { TaskRegistry } from "./registry.js";
import type { ProviderRegistry } from "./registry.js";
import type { RunRecord } from "./records.js";
import type { RunStore } from "./store.js";

export interface WorkerOptions {
  store: RunStore;
  tasks: TaskRegistry | readonly AnyTask[];
  providers: ProviderRegistry;
  workerId?: string;
  leaseMs?: number;
  pollIntervalMs?: number;
  logger?: Logger;
  telemetry?: RelayTelemetry;
}

interface AttemptCapture {
  provider?: string;
  model?: string;
  usage?: TokenUsage;
  estimatedCost?: number;
  providerRequestId?: string;
  calls: number;
}

export class RelayWorker {
  readonly workerId: string;
  private readonly store: RunStore;
  private readonly tasks: TaskRegistry;
  private readonly providers: ProviderRegistry;
  private readonly leaseMs: number;
  private readonly pollIntervalMs: number;
  private readonly logger: Logger;
  private readonly telemetry: RelayTelemetry;
  private stopping = false;

  constructor(options: WorkerOptions) {
    this.store = options.store;
    this.tasks =
      options.tasks instanceof TaskRegistry ? options.tasks : new TaskRegistry(options.tasks);
    this.providers = options.providers;
    this.workerId = options.workerId ?? `worker_${crypto.randomUUID().slice(0, 8)}`;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
    this.logger = options.logger ?? noopLogger;
    this.telemetry = options.telemetry ?? noopTelemetry;
  }

  async registerTasks(): Promise<void> {
    await Promise.all(
      this.tasks.values().map((task) => this.store.registerTask(task.id, task.version)),
    );
  }

  async processOne(): Promise<boolean> {
    await this.store.recoverExpiredLeases();
    const run = await this.store.claimNextRun(this.workerId, this.leaseMs);
    if (!run) return false;
    await this.execute(run);
    return true;
  }

  async start(signal?: AbortSignal): Promise<void> {
    this.stopping = false;
    await this.registerTasks();
    this.logger.info("worker.started", { workerId: this.workerId });
    while (!this.stopping && !signal?.aborted) {
      const processed = await this.processOne();
      if (!processed) await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }
    this.logger.info("worker.stopped", { workerId: this.workerId });
  }

  stop(): void {
    this.stopping = true;
  }

  private async execute(run: RunRecord): Promise<void> {
    const definition = this.tasks.get(run.taskKey, run.taskVersion);
    if (!definition) {
      await this.store.failRun(run.id, {
        kind: "application_error",
        retryable: false,
        message: `Task ${run.taskKey}@${run.taskVersion} is not registered in this worker`,
      });
      return;
    }

    await this.telemetry.withSpan(
      "relay.task",
      {
        "relay.task.id": definition.id,
        "relay.task.version": definition.version,
        "relay.run.id": run.id,
        ...(definition.telemetry.captureInput
          ? {
              "relay.input": JSON.stringify(
                definition.redact ? definition.redact({ input: run.input }) : run.input,
              ),
            }
          : {}),
      },
      async (taskSpan) => this.executeAttempt(run, definition, taskSpan),
    );
  }

  private async executeAttempt(
    run: RunRecord,
    definition: AnyTask,
    taskSpan: RelaySpan,
  ): Promise<void> {
    const details = await this.store.getRunDetails(run.id);
    const attemptNumber = (details?.attempts.length ?? 0) + 1;
    const first = details?.attempts[0];
    const discoveredPrimary =
      first?.provider && first.model ? `${first.provider}/${first.model}` : undefined;
    const modelOverride = modelForAttempt(
      definition.model,
      definition.fallback,
      definition.retry.attempts,
      attemptNumber,
      discoveredPrimary,
    );
    const preselected = modelOverride ? this.providers.resolve(modelOverride) : undefined;
    const attempt = await this.store.startAttempt(
      run.id,
      attemptNumber,
      preselected?.provider.id,
      preselected?.model,
    );
    const capture: AttemptCapture = { calls: 0 };
    const started = Date.now();
    const controller = new AbortController();
    const leaseRenewal = setInterval(
      async () => {
        const renewed = await this.store.renewLease(run.id, this.workerId, this.leaseMs);
        if (!renewed)
          controller.abort(
            new RelayFailure({
              kind: "cancelled",
              retryable: false,
              message: "Run no longer owns its lease",
            }),
          );
      },
      Math.max(250, Math.floor(this.leaseMs / 3)),
    );

    try {
      await this.telemetry.withSpan(
        "relay.attempt",
        {
          "relay.run.id": run.id,
          "relay.attempt.number": attemptNumber,
          ...(preselected
            ? { "ai.provider": preselected.provider.id, "ai.model": preselected.model }
            : {}),
        },
        async (attemptSpan) => {
          const output = await withTimeout(
            Promise.resolve(
              definition.run({
                input: run.input,
                runId: run.id,
                attempt: attemptNumber,
                signal: controller.signal,
                ai: this.createTaskAI(modelOverride, controller.signal, capture, attemptSpan),
              }),
            ),
            definition.timeoutMs,
            controller,
          );

          const validated = await definition.output.safeParseAsync(output);
          if (!validated.success) {
            throw new RelayFailure({
              kind: "schema_validation",
              retryable: true,
              message: "Task output failed schema validation",
              ...(capture.provider === undefined ? {} : { provider: capture.provider }),
              ...(capture.model === undefined ? {} : { model: capture.model }),
              details: validated.error.issues.map(
                (issue: { path: PropertyKey[]; code: string; message: string }) => ({
                  path: issue.path.map(String).join("."),
                  code: issue.code,
                  message: issue.message,
                }),
              ),
            });
          }

          if (definition.evaluate) {
            const decision = await definition.evaluate({
              input: run.input,
              output: validated.data,
              runId: run.id,
              attempt: attemptNumber,
            });
            const reviewRequired = "kind" in decision && decision.kind === "review";
            const passed = "kind" in decision ? decision.kind === "accept" : decision.passed;
            const reason = "reason" in decision ? decision.reason : undefined;
            await this.store.recordEvaluation({
              runId: run.id,
              attemptId: attempt.id,
              passed,
              reviewRequired,
              ...(decision.score === undefined ? {} : { score: decision.score }),
              ...(reason === undefined ? {} : { reason }),
            });
            if ("kind" in decision && decision.kind === "review") {
              await this.store.completeAttempt(attempt.id, {
                status: "succeeded",
                latencyMs: Date.now() - started,
                ...captureFields(capture),
              });
              await this.store.requireReview(
                run.id,
                validated.data,
                decision.reason,
                taskSpan.traceId,
              );
              this.logger.info("run.review_required", { runId: run.id, reason: decision.reason });
              return;
            }
            if (!passed) {
              throw new RelayFailure({
                kind: "evaluation_failure",
                retryable: true,
                message: reason ?? "Task evaluation failed",
                ...(capture.provider === undefined ? {} : { provider: capture.provider }),
                ...(capture.model === undefined ? {} : { model: capture.model }),
              });
            }
          }

          await this.store.completeAttempt(attempt.id, {
            status: "succeeded",
            latencyMs: Date.now() - started,
            ...captureFields(capture),
          });
          await this.store.completeRun(run.id, validated.data, taskSpan.traceId);
          attemptSpan.setAttributes(usageAttributes(capture));
          if (definition.telemetry.captureOutput) {
            attemptSpan.setAttributes({
              "relay.output": JSON.stringify(
                definition.redact
                  ? definition.redact({ input: run.input, output: validated.data })
                  : validated.data,
              ),
            });
          }
          this.logger.info("run.completed", {
            runId: run.id,
            task: definition.id,
            latencyMs: Date.now() - started,
          });
        },
      );
    } catch (error) {
      const failure = attachModel(classifyFailure(error), capture);
      const serialized = serializeFailure(failure);
      const status =
        failure.kind === "timeout"
          ? "timed_out"
          : failure.kind === "schema_validation"
            ? "validation_failed"
            : "failed";
      await this.store.completeAttempt(attempt.id, {
        status,
        failure: serialized,
        latencyMs: Date.now() - started,
        ...captureFields(capture),
      });

      const retry =
        failure.retryable &&
        shouldRetry(failure.kind, attemptNumber, definition.retry, definition.fallback.length);
      taskSpan.setAttributes({ "relay.failure.kind": failure.kind });
      if (retry) {
        const delayMs = computeBackoffMs(attemptNumber, definition.retry.backoff);
        await this.store.scheduleRetry(
          run.id,
          new Date(Date.now() + delayMs),
          serialized,
          taskSpan.traceId,
        );
        this.logger.warn("run.retrying", {
          runId: run.id,
          attempt: attemptNumber,
          delayMs,
          failureKind: failure.kind,
        });
      } else {
        await this.store.failRun(run.id, serialized, taskSpan.traceId);
        this.logger.error("run.failed", {
          runId: run.id,
          attempt: attemptNumber,
          failureKind: failure.kind,
        });
      }
    } finally {
      clearInterval(leaseRenewal);
    }
  }

  private createTaskAI(
    modelOverride: string | undefined,
    signal: AbortSignal,
    capture: AttemptCapture,
    span: RelaySpan,
  ) {
    const invoke = async <T>(
      kind: "text" | "object",
      input: Omit<GenerateTextInput, "signal"> | Omit<GenerateObjectInput<T>, "signal">,
    ): Promise<T> => {
      capture.calls += 1;
      if (capture.calls > 1) {
        throw new RelayFailure({
          kind: "application_error",
          retryable: false,
          message: "Relay v0.1 tasks may perform one AI generation per attempt",
        });
      }
      const reference = modelOverride ?? input.model;
      const { provider, model } = this.providers.resolve(reference);
      const result = await this.telemetry.withSpan(
        "ai.generate",
        { "ai.provider": provider.id, "ai.model": model },
        async (aiSpan) => {
          const providerInput = { ...input, model, signal };
          const output =
            kind === "text"
              ? await provider.generateText(providerInput as GenerateTextInput)
              : await provider.generateObject(providerInput as GenerateObjectInput<T>);
          aiSpan.setAttributes({
            "ai.provider": output.provider,
            "ai.model": output.model,
            ...(output.usage
              ? {
                  "ai.input_tokens": output.usage.inputTokens,
                  "ai.output_tokens": output.usage.outputTokens,
                }
              : {}),
            ...(output.estimatedCost === undefined
              ? {}
              : { "ai.estimated_cost": output.estimatedCost }),
          });
          return output as ModelResult<T>;
        },
      );
      capture.provider = result.provider;
      capture.model = result.model;
      if (result.usage) capture.usage = result.usage;
      if (result.estimatedCost !== undefined) capture.estimatedCost = result.estimatedCost;
      if (result.providerRequestId !== undefined)
        capture.providerRequestId = result.providerRequestId;
      span.setAttributes({ "ai.provider": result.provider, "ai.model": result.model });
      return result.value;
    };
    return {
      generateText: (input: Omit<GenerateTextInput, "signal">) => invoke<string>("text", input),
      generateObject: <T>(input: Omit<GenerateObjectInput<T>, "signal">) =>
        invoke<T>("object", input),
    };
  }
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  controller: AbortController,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const failure = new RelayFailure({
        kind: "timeout",
        retryable: true,
        message: `Attempt exceeded ${timeoutMs}ms timeout`,
      });
      controller.abort(failure);
      reject(failure);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function captureFields(capture: AttemptCapture) {
  return {
    ...(capture.provider === undefined ? {} : { provider: capture.provider }),
    ...(capture.model === undefined ? {} : { model: capture.model }),
    ...(capture.usage === undefined ? {} : { usage: capture.usage }),
    ...(capture.estimatedCost === undefined ? {} : { estimatedCost: capture.estimatedCost }),
    ...(capture.providerRequestId === undefined
      ? {}
      : { providerRequestId: capture.providerRequestId }),
  };
}

function usageAttributes(capture: AttemptCapture) {
  return capture.usage
    ? {
        "ai.input_tokens": capture.usage.inputTokens,
        "ai.output_tokens": capture.usage.outputTokens,
        ...(capture.estimatedCost === undefined
          ? {}
          : { "ai.estimated_cost": capture.estimatedCost }),
      }
    : {};
}

function attachModel(failure: RelayFailure, capture: AttemptCapture): RelayFailureShape {
  return {
    kind: failure.kind,
    retryable: failure.retryable,
    message: failure.message,
    ...((failure.provider ?? capture.provider)
      ? { provider: failure.provider ?? capture.provider }
      : {}),
    ...((failure.model ?? capture.model) ? { model: failure.model ?? capture.model } : {}),
    ...(failure.code === undefined ? {} : { code: failure.code }),
    ...(failure.details === undefined ? {} : { details: failure.details }),
  };
}
