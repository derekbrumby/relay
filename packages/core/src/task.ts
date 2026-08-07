import type { z } from "zod";
import type {
  AcceptDecision,
  EvaluationDecision,
  RetryOptions,
  ReviewDecision,
  TaskDefinition,
  TaskTelemetryOptions,
  PromptDefinition,
  TaskRunContext,
} from "./types.js";

const DEFAULT_RETRY_ON = ["provider_error", "rate_limit", "timeout", "schema_validation"] as const;

export interface TaskOptions<InputSchema extends z.ZodTypeAny, OutputSchema extends z.ZodTypeAny> {
  id: string;
  version?: string;
  input: InputSchema;
  output: OutputSchema;
  model?: string;
  prompt?: PromptDefinition<z.infer<InputSchema>>;
  retry?: RetryOptions;
  fallback?: { models: string[] };
  timeoutMs?: number;
  telemetry?: TaskTelemetryOptions;
  run: (
    context: TaskRunContext<z.infer<InputSchema>>,
  ) => Promise<z.infer<OutputSchema>> | z.infer<OutputSchema>;
  evaluate?: (context: {
    input: z.infer<InputSchema>;
    output: z.infer<OutputSchema>;
    runId: string;
    attempt: number;
  }) => Promise<EvaluationDecision> | EvaluationDecision;
  redact?: (context: { input: z.infer<InputSchema>; output?: z.infer<OutputSchema> }) => unknown;
}

export function task<
  const InputSchema extends z.ZodTypeAny,
  const OutputSchema extends z.ZodTypeAny,
>(
  options: TaskOptions<InputSchema, OutputSchema>,
): TaskDefinition<z.infer<InputSchema>, z.infer<OutputSchema>> {
  if (!/^[a-z0-9][a-z0-9-_]*$/i.test(options.id)) {
    throw new Error(
      `Invalid task id "${options.id}". Use letters, numbers, hyphens, or underscores.`,
    );
  }

  const attempts = options.retry?.attempts ?? 3;
  if (!Number.isInteger(attempts) || attempts < 1) {
    throw new Error("retry.attempts must be an integer greater than zero");
  }

  return Object.freeze({
    id: options.id,
    version: options.version ?? "1",
    input: options.input,
    output: options.output,
    ...(options.model === undefined ? {} : { model: options.model }),
    ...(options.prompt === undefined ? {} : { prompt: options.prompt }),
    retry: {
      attempts,
      backoff: options.retry?.backoff ?? "exponential",
      retryOn: [...(options.retry?.retryOn ?? DEFAULT_RETRY_ON)],
    },
    fallback: [...(options.fallback?.models ?? [])],
    timeoutMs: options.timeoutMs ?? 60_000,
    telemetry: {
      captureInput: options.telemetry?.captureInput ?? false,
      captureOutput: options.telemetry?.captureOutput ?? false,
    },
    run: options.run,
    ...(options.evaluate === undefined ? {} : { evaluate: options.evaluate }),
    ...(options.redact === undefined ? {} : { redact: options.redact }),
  }) as unknown as TaskDefinition<z.infer<InputSchema>, z.infer<OutputSchema>>;
}

export function review(reason: string, score?: number): ReviewDecision {
  return { kind: "review", reason, ...(score === undefined ? {} : { score }) };
}

export function accept(score?: number): AcceptDecision {
  return { kind: "accept", ...(score === undefined ? {} : { score }) };
}
