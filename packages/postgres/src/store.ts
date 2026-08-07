import { assertTransition, type RelayFailureShape, type RunStatus } from "@relay-ai/core";
import type {
  AttemptCompletion,
  AttemptRecord,
  EnqueueRunInput,
  EvaluationRecord,
  ReviewEvent,
  RunDetails,
  RunFilters,
  RunRecord,
  RunStore,
} from "@relay-ai/runtime";
import type { Pool, QueryResultRow } from "pg";

type DbRun = QueryResultRow & {
  id: string;
  task_id: string;
  task_key: string;
  task_version: string;
  status: RunStatus;
  input: unknown;
  output: unknown | null;
  failure: RelayFailureShape | null;
  idempotency_key: string | null;
  prompt_id: string | null;
  prompt_version: string | null;
  review_reason: string | null;
  trace_id: string | null;
  available_at: Date;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  lease_expires_at: Date | null;
  worker_id: string | null;
};

const RUN_SELECT = `
  SELECT r.*, t.task_key, t.version AS task_version
  FROM runs r
  JOIN tasks t ON t.id = r.task_id
`;

function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

export class PostgresRunStore implements RunStore {
  constructor(readonly pool: Pool) {}

  async registerTask(taskKey: string, version: string): Promise<string> {
    const result = await this.pool.query<{ id: string }>(
      `INSERT INTO tasks (id, task_key, version)
       VALUES ($1, $2, $3)
       ON CONFLICT (task_key, version) DO UPDATE SET task_key = EXCLUDED.task_key
       RETURNING id`,
      [createId("task"), taskKey, version],
    );
    return result.rows[0]!.id;
  }

  async enqueueRun(input: EnqueueRunInput): Promise<{ run: RunRecord; created: boolean }> {
    const taskId = await this.registerTask(input.taskKey, input.taskVersion);
    const runId = createId("run");
    const inserted = await this.pool.query<{ id: string }>(
      `INSERT INTO runs (
        id, task_id, status, input, idempotency_key, prompt_id, prompt_version
       ) VALUES ($1, $2, 'queued', $3::jsonb, $4, $5, $6)
       ON CONFLICT (task_id, idempotency_key) DO NOTHING
       RETURNING id`,
      [
        runId,
        taskId,
        JSON.stringify(input.input),
        input.idempotencyKey ?? null,
        input.promptId ?? null,
        input.promptVersion ?? null,
      ],
    );
    const created = inserted.rowCount === 1;
    const id = created ? runId : await this.findIdempotentRun(taskId, input.idempotencyKey!);
    const run = await this.getRun(id);
    if (!run) throw new Error(`Failed to read run ${id} after enqueue`);
    return { run, created };
  }

  async getRun(id: string): Promise<RunRecord | undefined> {
    const result = await this.pool.query<DbRun>(`${RUN_SELECT} WHERE r.id = $1`, [id]);
    const row = result.rows[0];
    return row ? mapRun(row) : undefined;
  }

  async getRunDetails(id: string): Promise<RunDetails | undefined> {
    const run = await this.getRun(id);
    if (!run) return undefined;
    const [attempts, evaluations, reviewEvents] = await Promise.all([
      this.pool.query(`SELECT * FROM attempts WHERE run_id = $1 ORDER BY attempt_number`, [id]),
      this.pool.query(`SELECT * FROM evaluations WHERE run_id = $1 ORDER BY created_at`, [id]),
      this.pool.query(`SELECT * FROM review_events WHERE run_id = $1 ORDER BY created_at`, [id]),
    ]);
    return {
      ...run,
      attempts: attempts.rows.map(mapAttempt),
      evaluations: evaluations.rows.map(mapEvaluation),
      reviewEvents: reviewEvents.rows.map(mapReviewEvent),
    };
  }

  async listRuns(filters: RunFilters = {}): Promise<RunRecord[]> {
    const values: unknown[] = [];
    const clauses: string[] = [];
    const add = (sql: string, value: unknown) => {
      values.push(value);
      clauses.push(sql.replace("?", `$${values.length}`));
    };
    if (filters.status) add("r.status = ?", filters.status);
    if (filters.task) add("t.task_key = ?", filters.task);
    if (filters.provider)
      add(
        "EXISTS (SELECT 1 FROM attempts a WHERE a.run_id = r.id AND a.provider = ?)",
        filters.provider,
      );
    if (filters.model)
      add("EXISTS (SELECT 1 FROM attempts a WHERE a.run_id = r.id AND a.model = ?)", filters.model);
    values.push(Math.min(filters.limit ?? 100, 500));
    const limitPosition = values.length;
    values.push(filters.offset ?? 0);
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const result = await this.pool.query<DbRun>(
      `${RUN_SELECT} ${where} ORDER BY r.created_at DESC LIMIT $${limitPosition} OFFSET $${limitPosition + 1}`,
      values,
    );
    return result.rows.map(mapRun);
  }

  async claimNextRun(workerId: string, leaseMs: number): Promise<RunRecord | undefined> {
    const result = await this.pool.query<DbRun>(
      `WITH candidate AS (
         SELECT id
         FROM runs
         WHERE status IN ('queued', 'retrying') AND available_at <= now()
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       ), claimed AS (
         UPDATE runs r
         SET status = 'running',
             worker_id = $1,
             lease_expires_at = now() + ($2 * interval '1 millisecond'),
             started_at = COALESCE(started_at, now())
         FROM candidate
         WHERE r.id = candidate.id
         RETURNING r.*
       )
       SELECT claimed.*, t.task_key, t.version AS task_version
       FROM claimed JOIN tasks t ON t.id = claimed.task_id`,
      [workerId, leaseMs],
    );
    const row = result.rows[0];
    return row ? mapRun(row) : undefined;
  }

  async renewLease(runId: string, workerId: string, leaseMs: number): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE runs
       SET lease_expires_at = now() + ($3 * interval '1 millisecond')
       WHERE id = $1 AND worker_id = $2 AND status = 'running'`,
      [runId, workerId, leaseMs],
    );
    return result.rowCount === 1;
  }

  async recoverExpiredLeases(): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const expired = await client.query<{ id: string }>(
        `SELECT id FROM runs
         WHERE status = 'running' AND lease_expires_at <= now()
         FOR UPDATE SKIP LOCKED`,
      );
      const ids = expired.rows.map((row) => row.id);
      if (!ids.length) {
        await client.query("COMMIT");
        return 0;
      }
      const failure = JSON.stringify({
        kind: "timeout",
        retryable: true,
        message: "Worker lease expired",
      });
      await client.query(
        `UPDATE attempts
         SET status = 'timed_out', failure_kind = 'timeout', error = $2::jsonb,
             completed_at = now(), latency_ms = EXTRACT(EPOCH FROM (now() - started_at)) * 1000
         WHERE run_id = ANY($1::text[]) AND status = 'running'`,
        [ids, failure],
      );
      await client.query(
        `UPDATE runs
         SET status = 'queued', worker_id = NULL, lease_expires_at = NULL, available_at = now()
         WHERE id = ANY($1::text[])`,
        [ids],
      );
      await client.query("COMMIT");
      return ids.length;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async startAttempt(
    runId: string,
    attemptNumber: number,
    provider?: string,
    model?: string,
  ): Promise<AttemptRecord> {
    const run = await this.requireRun(runId);
    if (run.status !== "running") throw new Error(`Run ${runId} is not running`);
    const result = await this.pool.query(
      `INSERT INTO attempts (id, run_id, attempt_number, provider, model, status)
       VALUES ($1, $2, $3, $4, $5, 'running') RETURNING *`,
      [createId("attempt"), runId, attemptNumber, provider ?? null, model ?? null],
    );
    return mapAttempt(result.rows[0]);
  }

  async completeAttempt(attemptId: string, completion: AttemptCompletion): Promise<void> {
    const result = await this.pool.query(
      `UPDATE attempts SET
         status = $2, provider = COALESCE($3, provider), model = COALESCE($4, model),
         failure_kind = $5, error = $6::jsonb, latency_ms = $7,
         input_tokens = $8, output_tokens = $9, cached_input_tokens = $10,
         estimated_cost = $11, provider_request_id = $12, completed_at = now()
       WHERE id = $1 AND status = 'running'`,
      [
        attemptId,
        completion.status,
        completion.provider ?? null,
        completion.model ?? null,
        completion.failure?.kind ?? null,
        completion.failure ? JSON.stringify(completion.failure) : null,
        completion.latencyMs,
        completion.usage?.inputTokens ?? null,
        completion.usage?.outputTokens ?? null,
        completion.usage?.cachedInputTokens ?? null,
        completion.estimatedCost ?? null,
        completion.providerRequestId ?? null,
      ],
    );
    if (result.rowCount !== 1) throw new Error(`Attempt ${attemptId} was not running`);
  }

  async recordEvaluation(
    input: Omit<EvaluationRecord, "id" | "createdAt">,
  ): Promise<EvaluationRecord> {
    const result = await this.pool.query(
      `INSERT INTO evaluations (id, run_id, attempt_id, passed, score, reason, review_required)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        createId("eval"),
        input.runId,
        input.attemptId,
        input.passed,
        input.score ?? null,
        input.reason ?? null,
        input.reviewRequired,
      ],
    );
    return mapEvaluation(result.rows[0]);
  }

  async completeRun(runId: string, output: unknown, traceId?: string): Promise<void> {
    await this.transitionRun(
      runId,
      "succeeded",
      `output = $3::jsonb, trace_id = $4, completed_at = now()`,
      [JSON.stringify(output), traceId || null],
    );
  }

  async failRun(runId: string, failure: RelayFailureShape, traceId?: string): Promise<void> {
    await this.transitionRun(
      runId,
      "failed",
      `failure = $3::jsonb, trace_id = $4, completed_at = now()`,
      [JSON.stringify(failure), traceId || null],
    );
  }

  async scheduleRetry(
    runId: string,
    availableAt: Date,
    failure: RelayFailureShape,
    traceId?: string,
  ): Promise<void> {
    await this.transitionRun(
      runId,
      "retrying",
      `available_at = $3, failure = $4::jsonb, trace_id = $5`,
      [availableAt, JSON.stringify(failure), traceId || null],
    );
  }

  async requireReview(
    runId: string,
    output: unknown,
    reason: string,
    traceId?: string,
  ): Promise<void> {
    await this.transitionRun(
      runId,
      "review_required",
      `output = $3::jsonb, review_reason = $4, trace_id = $5`,
      [JSON.stringify(output), reason, traceId || null],
    );
    await this.insertReviewEvent({ runId, action: "requested", reason });
  }

  async cancelRun(runId: string): Promise<boolean> {
    const run = await this.requireRun(runId);
    if (["succeeded", "failed", "cancelled"].includes(run.status)) return false;
    const failure = { kind: "cancelled", retryable: false, message: "Run cancelled" };
    await this.transitionRun(runId, "cancelled", `failure = $3::jsonb, completed_at = now()`, [
      JSON.stringify(failure),
    ]);
    return true;
  }

  async approveRun(runId: string, output: unknown, actor?: string): Promise<ReviewEvent> {
    await this.transitionRun(runId, "succeeded", `output = $3::jsonb, completed_at = now()`, [
      JSON.stringify(output),
    ]);
    return this.insertReviewEvent({
      runId,
      action: "approved",
      output,
      ...(actor === undefined ? {} : { actor }),
    });
  }

  async rejectRun(runId: string, reason?: string, actor?: string): Promise<ReviewEvent> {
    const message = reason ?? "Rejected by reviewer";
    await this.transitionRun(runId, "failed", `failure = $3::jsonb, completed_at = now()`, [
      JSON.stringify({ kind: "evaluation_failure", retryable: false, message }),
    ]);
    return this.insertReviewEvent({
      runId,
      action: "rejected",
      ...(reason === undefined ? {} : { reason }),
      ...(actor === undefined ? {} : { actor }),
    });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async transitionRun(
    runId: string,
    to: RunStatus,
    assignments: string,
    values: unknown[],
  ): Promise<void> {
    const current = await this.requireRun(runId);
    assertTransition(current.status, to);
    const result = await this.pool.query(
      `UPDATE runs SET status = $2, ${assignments}, worker_id = NULL, lease_expires_at = NULL
       WHERE id = $1 AND status = $${values.length + 3}`,
      [runId, to, ...values, current.status],
    );
    if (result.rowCount !== 1)
      throw new Error(`Concurrent state transition detected for run ${runId}`);
  }

  private async requireRun(runId: string): Promise<RunRecord> {
    const run = await this.getRun(runId);
    if (!run) throw new Error(`Run ${runId} was not found`);
    return run;
  }

  private async findIdempotentRun(taskId: string, key: string): Promise<string> {
    const result = await this.pool.query<{ id: string }>(
      "SELECT id FROM runs WHERE task_id = $1 AND idempotency_key = $2",
      [taskId, key],
    );
    const row = result.rows[0];
    if (!row) throw new Error("Idempotent enqueue lost its winning run");
    return row.id;
  }

  private async insertReviewEvent(
    input: Omit<ReviewEvent, "id" | "createdAt">,
  ): Promise<ReviewEvent> {
    const result = await this.pool.query(
      `INSERT INTO review_events (id, run_id, action, actor, output, reason)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6) RETURNING *`,
      [
        createId("review"),
        input.runId,
        input.action,
        input.actor ?? null,
        input.output === undefined ? null : JSON.stringify(input.output),
        input.reason ?? null,
      ],
    );
    return mapReviewEvent(result.rows[0]);
  }
}

function mapRun(row: DbRun): RunRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    taskKey: row.task_key,
    taskVersion: row.task_version,
    status: row.status,
    input: row.input,
    availableAt: new Date(row.available_at),
    createdAt: new Date(row.created_at),
    ...(row.output === null ? {} : { output: row.output }),
    ...(row.failure === null ? {} : { failure: row.failure }),
    ...(row.idempotency_key === null ? {} : { idempotencyKey: row.idempotency_key }),
    ...(row.prompt_id === null ? {} : { promptId: row.prompt_id }),
    ...(row.prompt_version === null ? {} : { promptVersion: row.prompt_version }),
    ...(row.review_reason === null ? {} : { reviewReason: row.review_reason }),
    ...(row.trace_id === null ? {} : { traceId: row.trace_id }),
    ...(row.started_at === null ? {} : { startedAt: new Date(row.started_at) }),
    ...(row.completed_at === null ? {} : { completedAt: new Date(row.completed_at) }),
    ...(row.lease_expires_at === null ? {} : { leaseExpiresAt: new Date(row.lease_expires_at) }),
    ...(row.worker_id === null ? {} : { workerId: row.worker_id }),
  };
}

function mapAttempt(row: any): AttemptRecord {
  return {
    id: row.id,
    runId: row.run_id,
    attemptNumber: row.attempt_number,
    status: row.status,
    startedAt: new Date(row.started_at),
    ...(row.provider === null ? {} : { provider: row.provider }),
    ...(row.model === null ? {} : { model: row.model }),
    ...(row.failure_kind === null ? {} : { failureKind: row.failure_kind }),
    ...(row.error === null ? {} : { error: row.error }),
    ...(row.latency_ms === null ? {} : { latencyMs: row.latency_ms }),
    ...(row.input_tokens === null
      ? {}
      : {
          usage: {
            inputTokens: row.input_tokens,
            outputTokens: row.output_tokens ?? 0,
            ...(row.cached_input_tokens === null
              ? {}
              : { cachedInputTokens: row.cached_input_tokens }),
          },
        }),
    ...(row.estimated_cost === null ? {} : { estimatedCost: Number(row.estimated_cost) }),
    ...(row.provider_request_id === null ? {} : { providerRequestId: row.provider_request_id }),
    ...(row.completed_at === null ? {} : { completedAt: new Date(row.completed_at) }),
  };
}

function mapEvaluation(row: any): EvaluationRecord {
  return {
    id: row.id,
    runId: row.run_id,
    attemptId: row.attempt_id,
    passed: row.passed,
    reviewRequired: row.review_required,
    createdAt: new Date(row.created_at),
    ...(row.score === null ? {} : { score: row.score }),
    ...(row.reason === null ? {} : { reason: row.reason }),
  };
}

function mapReviewEvent(row: any): ReviewEvent {
  return {
    id: row.id,
    runId: row.run_id,
    action: row.action,
    createdAt: new Date(row.created_at),
    ...(row.actor === null ? {} : { actor: row.actor }),
    ...(row.output === null ? {} : { output: row.output }),
    ...(row.reason === null ? {} : { reason: row.reason }),
  };
}
