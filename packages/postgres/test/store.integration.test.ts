import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { migrate } from "../src/migrate.js";
import { PostgresRunStore } from "../src/store.js";

describe("PostgresRunStore", () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let store: PostgresRunStore;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    pool = new Pool({ connectionString: container.getConnectionUri() });
    store = new PostgresRunStore(pool);
    await migrate(pool);
  });

  afterAll(async () => {
    await store?.close();
    await container?.stop();
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE review_events, evaluations, attempts, runs, tasks CASCADE");
  });

  it("enqueues idempotently", async () => {
    const first = await store.enqueueRun({
      taskKey: "invoice",
      taskVersion: "1",
      input: { text: "first" },
      idempotencyKey: "invoice:1",
    });
    const second = await store.enqueueRun({
      taskKey: "invoice",
      taskVersion: "1",
      input: { text: "second" },
      idempotencyKey: "invoice:1",
    });
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.run.id).toBe(first.run.id);
  });

  it("uses SKIP LOCKED so concurrent workers claim different runs", async () => {
    await store.enqueueRun({ taskKey: "parallel", taskVersion: "1", input: { n: 1 } });
    await store.enqueueRun({ taskKey: "parallel", taskVersion: "1", input: { n: 2 } });
    const [a, b] = await Promise.all([
      store.claimNextRun("worker-a", 10_000),
      store.claimNextRun("worker-b", 10_000),
    ]);
    expect(a?.id).toBeTruthy();
    expect(b?.id).toBeTruthy();
    expect(a?.id).not.toBe(b?.id);
  });

  it("recovers an expired lease and its abandoned attempt", async () => {
    const { run } = await store.enqueueRun({ taskKey: "recover", taskVersion: "1", input: {} });
    const claimed = await store.claimNextRun("worker-dead", 1);
    expect(claimed?.id).toBe(run.id);
    await store.startAttempt(run.id, 1, "fake", "model");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await store.recoverExpiredLeases()).toBeGreaterThanOrEqual(1);
    const details = await store.getRunDetails(run.id);
    expect(details?.status).toBe("queued");
    expect(details?.attempts[0]?.status).toBe("timed_out");
  });
});
