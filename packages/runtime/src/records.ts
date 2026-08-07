import type {
  AttemptStatus,
  FailureKind,
  RelayFailureShape,
  RunStatus,
  TokenUsage,
} from "@relay-ai/core";

export interface RunRecord {
  id: string;
  taskId: string;
  taskKey: string;
  taskVersion: string;
  status: RunStatus;
  input: unknown;
  output?: unknown;
  idempotencyKey?: string;
  promptId?: string;
  promptVersion?: string;
  traceId?: string;
  failure?: RelayFailureShape;
  reviewReason?: string;
  availableAt: Date;
  createdAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  leaseExpiresAt?: Date;
  workerId?: string;
}

export interface AttemptRecord {
  id: string;
  runId: string;
  attemptNumber: number;
  provider?: string;
  model?: string;
  status: AttemptStatus;
  failureKind?: FailureKind;
  error?: RelayFailureShape;
  latencyMs?: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  providerRequestId?: string;
  startedAt: Date;
  completedAt?: Date;
}

export interface EvaluationRecord {
  id: string;
  runId: string;
  attemptId: string;
  passed: boolean;
  score?: number;
  reason?: string;
  reviewRequired: boolean;
  createdAt: Date;
}

export interface ReviewEvent {
  id: string;
  runId: string;
  action: "requested" | "approved" | "rejected";
  actor?: string;
  output?: unknown;
  reason?: string;
  createdAt: Date;
}

export interface RunDetails extends RunRecord {
  attempts: AttemptRecord[];
  evaluations: EvaluationRecord[];
  reviewEvents: ReviewEvent[];
}

export interface RunFilters {
  status?: RunStatus;
  task?: string;
  provider?: string;
  model?: string;
  limit?: number;
  offset?: number;
}

export interface EnqueueRunInput {
  taskKey: string;
  taskVersion: string;
  input: unknown;
  idempotencyKey?: string;
  promptId?: string;
  promptVersion?: string;
}

export interface AttemptCompletion {
  status: Exclude<AttemptStatus, "running">;
  provider?: string;
  model?: string;
  failure?: RelayFailureShape;
  latencyMs: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  providerRequestId?: string;
}
