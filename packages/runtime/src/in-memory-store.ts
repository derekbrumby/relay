import { assertTransition, type RelayFailureShape } from "@relay-ai/core";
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
import type { RunStore } from "./store.js";

function id(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export class InMemoryRunStore implements RunStore {
  private readonly tasks = new Map<string, string>();
  private readonly runs = new Map<string, RunRecord>();
  private readonly attempts = new Map<string, AttemptRecord>();
  private readonly evaluations = new Map<string, EvaluationRecord>();
  private readonly reviewEvents = new Map<string, ReviewEvent>();

  async registerTask(taskKey: string, version: string): Promise<string> {
    const key = `${taskKey}@${version}`;
    const existing = this.tasks.get(key);
    if (existing) return existing;
    const taskId = id("task");
    this.tasks.set(key, taskId);
    return taskId;
  }

  async enqueueRun(input: EnqueueRunInput): Promise<{ run: RunRecord; created: boolean }> {
    const taskId = await this.registerTask(input.taskKey, input.taskVersion);
    if (input.idempotencyKey) {
      const existing = [...this.runs.values()].find(
        (run) =>
          run.taskKey === input.taskKey &&
          run.taskVersion === input.taskVersion &&
          run.idempotencyKey === input.idempotencyKey,
      );
      if (existing) return { run: structuredClone(existing), created: false };
    }
    const now = new Date();
    const run: RunRecord = {
      id: id("run"),
      taskId,
      taskKey: input.taskKey,
      taskVersion: input.taskVersion,
      status: "queued",
      input: structuredClone(input.input),
      availableAt: now,
      createdAt: now,
      ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
      ...(input.promptId === undefined ? {} : { promptId: input.promptId }),
      ...(input.promptVersion === undefined ? {} : { promptVersion: input.promptVersion }),
    };
    this.runs.set(run.id, run);
    return { run: structuredClone(run), created: true };
  }

  async getRun(id: string): Promise<RunRecord | undefined> {
    const run = this.runs.get(id);
    return run ? structuredClone(run) : undefined;
  }

  async getRunDetails(id: string): Promise<RunDetails | undefined> {
    const run = await this.getRun(id);
    if (!run) return undefined;
    return {
      ...run,
      attempts: [...this.attempts.values()]
        .filter((attempt) => attempt.runId === id)
        .sort((a, b) => a.attemptNumber - b.attemptNumber)
        .map((attempt) => structuredClone(attempt)),
      evaluations: [...this.evaluations.values()]
        .filter((evaluation) => evaluation.runId === id)
        .map((evaluation) => structuredClone(evaluation)),
      reviewEvents: [...this.reviewEvents.values()]
        .filter((event) => event.runId === id)
        .map((event) => structuredClone(event)),
    };
  }

  async listRuns(filters: RunFilters = {}): Promise<RunRecord[]> {
    return [...this.runs.values()]
      .filter((run) => !filters.status || run.status === filters.status)
      .filter((run) => !filters.task || run.taskKey === filters.task)
      .filter((run) => {
        if (!filters.provider && !filters.model) return true;
        return [...this.attempts.values()].some(
          (attempt) =>
            attempt.runId === run.id &&
            (!filters.provider || attempt.provider === filters.provider) &&
            (!filters.model || attempt.model === filters.model),
        );
      })
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(filters.offset ?? 0, (filters.offset ?? 0) + (filters.limit ?? 100))
      .map((run) => structuredClone(run));
  }

  async claimNextRun(workerId: string, leaseMs: number): Promise<RunRecord | undefined> {
    const now = new Date();
    const candidate = [...this.runs.values()]
      .filter(
        (run) =>
          (run.status === "queued" || run.status === "retrying") &&
          run.availableAt.getTime() <= now.getTime(),
      )
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
    if (!candidate) return undefined;
    assertTransition(candidate.status, "running");
    candidate.status = "running";
    candidate.startedAt ??= now;
    candidate.workerId = workerId;
    candidate.leaseExpiresAt = new Date(now.getTime() + leaseMs);
    return structuredClone(candidate);
  }

  async renewLease(runId: string, workerId: string, leaseMs: number): Promise<boolean> {
    const run = this.runs.get(runId);
    if (!run || run.status !== "running" || run.workerId !== workerId) return false;
    run.leaseExpiresAt = new Date(Date.now() + leaseMs);
    return true;
  }

  async recoverExpiredLeases(): Promise<number> {
    let recovered = 0;
    const now = Date.now();
    for (const run of this.runs.values()) {
      if (run.status !== "running" || !run.leaseExpiresAt || run.leaseExpiresAt.getTime() > now)
        continue;
      assertTransition(run.status, "queued");
      run.status = "queued";
      run.availableAt = new Date();
      delete run.workerId;
      delete run.leaseExpiresAt;
      const active = [...this.attempts.values()].find(
        (attempt) => attempt.runId === run.id && attempt.status === "running",
      );
      if (active) {
        active.status = "timed_out";
        active.failureKind = "timeout";
        active.error = { kind: "timeout", retryable: true, message: "Worker lease expired" };
        active.completedAt = new Date();
        active.latencyMs = active.completedAt.getTime() - active.startedAt.getTime();
      }
      recovered += 1;
    }
    return recovered;
  }

  async startAttempt(
    runId: string,
    attemptNumber: number,
    provider?: string,
    model?: string,
  ): Promise<AttemptRecord> {
    const run = this.requireRun(runId);
    if (run.status !== "running") throw new Error(`Run ${runId} is not running`);
    const prior = [...this.attempts.values()].filter((attempt) => attempt.runId === runId);
    const expected = prior.length + 1;
    if (attemptNumber !== expected) {
      throw new Error(
        `Attempt numbers must be monotonic; expected ${expected}, received ${attemptNumber}`,
      );
    }
    const attempt: AttemptRecord = {
      id: id("attempt"),
      runId,
      attemptNumber,
      status: "running",
      startedAt: new Date(),
      ...(provider === undefined ? {} : { provider }),
      ...(model === undefined ? {} : { model }),
    };
    this.attempts.set(attempt.id, attempt);
    return structuredClone(attempt);
  }

  async completeAttempt(attemptId: string, completion: AttemptCompletion): Promise<void> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} was not found`);
    if (attempt.status !== "running") throw new Error(`Attempt ${attemptId} is already complete`);
    Object.assign(attempt, completion, { completedAt: new Date() });
    if (completion.failure) attempt.failureKind = completion.failure.kind;
  }

  async recordEvaluation(
    input: Omit<EvaluationRecord, "id" | "createdAt">,
  ): Promise<EvaluationRecord> {
    const evaluation: EvaluationRecord = { ...input, id: id("eval"), createdAt: new Date() };
    this.evaluations.set(evaluation.id, evaluation);
    return structuredClone(evaluation);
  }

  async completeRun(runId: string, output: unknown, traceId?: string): Promise<void> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "succeeded");
    Object.assign(run, {
      status: "succeeded",
      output: structuredClone(output),
      completedAt: new Date(),
      ...(traceId ? { traceId } : {}),
    });
    this.clearLease(run);
  }

  async failRun(runId: string, failure: RelayFailureShape, traceId?: string): Promise<void> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "failed");
    Object.assign(run, {
      status: "failed",
      failure: structuredClone(failure),
      completedAt: new Date(),
      ...(traceId ? { traceId } : {}),
    });
    this.clearLease(run);
  }

  async scheduleRetry(
    runId: string,
    availableAt: Date,
    failure: RelayFailureShape,
    traceId?: string,
  ): Promise<void> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "retrying");
    Object.assign(run, {
      status: "retrying",
      availableAt,
      failure: structuredClone(failure),
      ...(traceId ? { traceId } : {}),
    });
    this.clearLease(run);
  }

  async requireReview(
    runId: string,
    output: unknown,
    reason: string,
    traceId?: string,
  ): Promise<void> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "review_required");
    Object.assign(run, {
      status: "review_required",
      output: structuredClone(output),
      reviewReason: reason,
      ...(traceId ? { traceId } : {}),
    });
    this.clearLease(run);
    this.addReviewEvent({ runId, action: "requested", reason });
  }

  async cancelRun(runId: string): Promise<boolean> {
    const run = this.requireRun(runId);
    if (["succeeded", "failed", "cancelled"].includes(run.status)) return false;
    assertTransition(run.status, "cancelled");
    run.status = "cancelled";
    run.completedAt = new Date();
    run.failure = { kind: "cancelled", retryable: false, message: "Run cancelled" };
    this.clearLease(run);
    return true;
  }

  async approveRun(runId: string, output: unknown, actor?: string): Promise<ReviewEvent> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "succeeded");
    run.status = "succeeded";
    run.output = structuredClone(output);
    run.completedAt = new Date();
    return structuredClone(
      this.addReviewEvent({
        runId,
        action: "approved",
        output,
        ...(actor === undefined ? {} : { actor }),
      }),
    );
  }

  async rejectRun(runId: string, reason?: string, actor?: string): Promise<ReviewEvent> {
    const run = this.requireRun(runId);
    assertTransition(run.status, "failed");
    run.status = "failed";
    run.completedAt = new Date();
    run.failure = {
      kind: "evaluation_failure",
      retryable: false,
      message: reason ?? "Rejected by reviewer",
    };
    return structuredClone(
      this.addReviewEvent({
        runId,
        action: "rejected",
        ...(reason === undefined ? {} : { reason }),
        ...(actor === undefined ? {} : { actor }),
      }),
    );
  }

  async close(): Promise<void> {}

  private requireRun(runId: string): RunRecord {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`Run ${runId} was not found`);
    return run;
  }

  private clearLease(run: RunRecord): void {
    delete run.workerId;
    delete run.leaseExpiresAt;
  }

  private addReviewEvent(input: Omit<ReviewEvent, "id" | "createdAt">): ReviewEvent {
    const event: ReviewEvent = { ...input, id: id("review"), createdAt: new Date() };
    this.reviewEvents.set(event.id, event);
    return event;
  }
}
