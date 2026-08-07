import { isTerminalStatus, type AnyTask, type TaskInput, type TaskOutput } from "@relay-ai/core";
import type { RunRecord } from "./records.js";
import type { RunStore } from "./store.js";

export interface RunOptions {
  idempotencyKey?: string;
}

export interface ResultOptions {
  pollIntervalMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class RunFailedError extends Error {
  constructor(readonly run: RunRecord) {
    super(`Run ${run.id} ${run.status}${run.failure ? `: ${run.failure.message}` : ""}`);
    this.name = "RunFailedError";
  }
}

export class RunHandle<Output> {
  readonly status: "queued";
  constructor(
    readonly id: string,
    private readonly store: RunStore,
  ) {
    this.status = "queued";
  }

  async inspect(): Promise<RunRecord> {
    const run = await this.store.getRun(this.id);
    if (!run) throw new Error(`Run ${this.id} was not found`);
    return run;
  }

  async result(options: ResultOptions = {}): Promise<Output> {
    const pollIntervalMs = options.pollIntervalMs ?? 100;
    const timeoutMs = options.timeoutMs ?? 120_000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() <= deadline) {
      if (options.signal?.aborted)
        throw options.signal.reason ?? new DOMException("Aborted", "AbortError");
      const run = await this.inspect();
      if (run.status === "succeeded") return run.output as Output;
      if (run.status === "review_required") {
        throw new RunFailedError(run);
      }
      if (isTerminalStatus(run.status)) throw new RunFailedError(run);
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
    throw new Error(`Timed out waiting for run ${this.id}`);
  }
}

export class RelayClient {
  readonly runs: {
    cancel: (runId: string) => Promise<boolean>;
    approve: (runId: string, correctedOutput: unknown, actor?: string) => Promise<void>;
    reject: (runId: string, reason?: string, actor?: string) => Promise<void>;
    inspect: (runId: string) => ReturnType<RunStore["getRunDetails"]>;
  };

  constructor(private readonly store: RunStore) {
    this.runs = {
      cancel: (runId) => this.store.cancelRun(runId),
      approve: async (runId, output, actor) => {
        await this.store.approveRun(runId, output, actor);
      },
      reject: async (runId, reason, actor) => {
        await this.store.rejectRun(runId, reason, actor);
      },
      inspect: (runId) => this.store.getRunDetails(runId),
    };
  }

  async run<T extends AnyTask>(
    definition: T,
    input: TaskInput<T>,
    options: RunOptions = {},
  ): Promise<RunHandle<TaskOutput<T>>> {
    const validatedInput = await definition.input.parseAsync(input);
    await this.store.registerTask(definition.id, definition.version);
    const { run } = await this.store.enqueueRun({
      taskKey: definition.id,
      taskVersion: definition.version,
      input: validatedInput,
      ...(options.idempotencyKey === undefined ? {} : { idempotencyKey: options.idempotencyKey }),
      ...(definition.prompt === undefined
        ? {}
        : { promptId: definition.prompt.id, promptVersion: definition.prompt.version }),
    });
    return new RunHandle<TaskOutput<T>>(run.id, this.store);
  }
}
