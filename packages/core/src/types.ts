import type { z } from "zod";

export type RunStatus =
  "queued" | "running" | "retrying" | "review_required" | "succeeded" | "failed" | "cancelled";

export type AttemptStatus = "running" | "succeeded" | "failed" | "timed_out" | "validation_failed";

export type FailureKind =
  | "provider_error"
  | "rate_limit"
  | "timeout"
  | "schema_validation"
  | "evaluation_failure"
  | "application_error"
  | "cancelled";

export interface RelayFailureShape {
  kind: FailureKind;
  retryable: boolean;
  message: string;
  provider?: string;
  model?: string;
  code?: string;
  details?: unknown;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

export interface ModelResult<T> {
  value: T;
  provider: string;
  model: string;
  usage?: TokenUsage;
  estimatedCost?: number;
  providerRequestId?: string;
  raw?: unknown;
}

export interface GenerateTextInput {
  model: string;
  prompt: string;
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  metadata?: Record<string, string>;
}

export interface GenerateObjectInput<T> extends GenerateTextInput {
  schema: z.ZodType<T>;
  schemaName?: string;
}

export interface AIProvider {
  readonly id: string;
  generateText(input: GenerateTextInput): Promise<ModelResult<string>>;
  generateObject<T>(input: GenerateObjectInput<T>): Promise<ModelResult<T>>;
}

export interface TaskAI {
  generateText(input: Omit<GenerateTextInput, "signal">): Promise<string>;
  generateObject<T>(input: Omit<GenerateObjectInput<T>, "signal">): Promise<T>;
}

export interface EvaluationResult {
  passed: boolean;
  score?: number;
  reason?: string;
}

export interface ReviewDecision {
  kind: "review";
  reason: string;
  score?: number;
}

export interface AcceptDecision {
  kind: "accept";
  score?: number;
}

export type EvaluationDecision = EvaluationResult | ReviewDecision | AcceptDecision;

export type BackoffType = "fixed" | "linear" | "exponential";

export interface BackoffOptions {
  type: BackoffType;
  initialMs?: number;
  maxMs?: number;
  jitter?: boolean;
}

export interface RetryOptions {
  attempts?: number;
  backoff?: BackoffType | BackoffOptions;
  retryOn?: FailureKind[];
}

export interface PromptDefinition<Input> {
  id: string;
  version: string;
  render: (input: Input) => string;
}

export interface TaskTelemetryOptions {
  captureInput?: boolean;
  captureOutput?: boolean;
}

export interface TaskRunContext<Input> {
  input: Input;
  ai: TaskAI;
  runId: string;
  attempt: number;
  signal: AbortSignal;
}

export interface TaskDefinition<Input, Output> {
  readonly id: string;
  readonly version: string;
  readonly input: z.ZodType<Input>;
  readonly output: z.ZodType<Output>;
  readonly model?: string;
  readonly prompt?: PromptDefinition<Input>;
  readonly retry: Required<Pick<RetryOptions, "attempts" | "retryOn">> & {
    backoff: BackoffType | BackoffOptions;
  };
  readonly fallback: readonly string[];
  readonly timeoutMs: number;
  readonly telemetry: Required<TaskTelemetryOptions>;
  readonly run: (context: TaskRunContext<Input>) => Promise<Output> | Output;
  readonly evaluate?: (context: {
    input: Input;
    output: Output;
    runId: string;
    attempt: number;
  }) => Promise<EvaluationDecision> | EvaluationDecision;
  readonly redact?: (context: { input: Input; output?: Output }) => unknown;
}

export type AnyTask = TaskDefinition<any, any>;
export type TaskInput<T extends AnyTask> = T extends TaskDefinition<infer I, any> ? I : never;
export type TaskOutput<T extends AnyTask> = T extends TaskDefinition<any, infer O> ? O : never;

export interface Logger {
  debug(event: string, fields?: Record<string, unknown>): void;
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
}
