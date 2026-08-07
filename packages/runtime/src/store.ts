import type { RelayFailureShape } from "@relay-ai/core";
import type {
  AttemptCompletion,
  AttemptRecord,
  EnqueueRunInput,
  EvaluationRecord,
  ReviewEvent,
  RunDetails,
  RunFilters,
  RunRecord,
} from "./records.js";

export interface RunStore {
  registerTask(taskKey: string, version: string): Promise<string>;
  enqueueRun(input: EnqueueRunInput): Promise<{ run: RunRecord; created: boolean }>;
  getRun(id: string): Promise<RunRecord | undefined>;
  getRunDetails(id: string): Promise<RunDetails | undefined>;
  listRuns(filters?: RunFilters): Promise<RunRecord[]>;
  claimNextRun(workerId: string, leaseMs: number): Promise<RunRecord | undefined>;
  renewLease(runId: string, workerId: string, leaseMs: number): Promise<boolean>;
  recoverExpiredLeases(): Promise<number>;
  startAttempt(
    runId: string,
    attemptNumber: number,
    provider?: string,
    model?: string,
  ): Promise<AttemptRecord>;
  completeAttempt(attemptId: string, completion: AttemptCompletion): Promise<void>;
  recordEvaluation(input: Omit<EvaluationRecord, "id" | "createdAt">): Promise<EvaluationRecord>;
  completeRun(runId: string, output: unknown, traceId?: string): Promise<void>;
  failRun(runId: string, failure: RelayFailureShape, traceId?: string): Promise<void>;
  scheduleRetry(
    runId: string,
    availableAt: Date,
    failure: RelayFailureShape,
    traceId?: string,
  ): Promise<void>;
  requireReview(runId: string, output: unknown, reason: string, traceId?: string): Promise<void>;
  cancelRun(runId: string): Promise<boolean>;
  approveRun(runId: string, output: unknown, actor?: string): Promise<ReviewEvent>;
  rejectRun(runId: string, reason?: string, actor?: string): Promise<ReviewEvent>;
  close(): Promise<void>;
}
