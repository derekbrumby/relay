import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "../components/empty-state";
import { StatusPill } from "../components/status-pill";
import { formatDuration, formatRelative } from "../lib/format";
import { getStore } from "../lib/store";
import styles from "./dashboard.module.css";

export const dynamic = "force-dynamic";

const Filters = z.object({
  status: z
    .enum(["queued", "running", "retrying", "review_required", "succeeded", "failed", "cancelled"])
    .optional()
    .catch(undefined),
  task: z.string().trim().max(100).optional().catch(undefined),
  provider: z.string().trim().max(100).optional().catch(undefined),
  model: z.string().trim().max(200).optional().catch(undefined),
});

export default async function RunsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const filters = Filters.parse(
    Object.fromEntries(
      Object.entries(raw).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]),
    ),
  );
  const store = getStore();
  const runs = await store.listRuns({
    limit: 100,
    ...(filters.status === undefined ? {} : { status: filters.status }),
    ...(filters.task === undefined ? {} : { task: filters.task }),
    ...(filters.provider === undefined ? {} : { provider: filters.provider }),
    ...(filters.model === undefined ? {} : { model: filters.model }),
  });
  const details = await Promise.all(runs.map((run) => store.getRunDetails(run.id)));
  const active = runs.filter((run) =>
    ["queued", "running", "retrying"].includes(run.status),
  ).length;
  const review = runs.filter((run) => run.status === "review_required").length;
  const failed = runs.filter((run) => run.status === "failed").length;

  return (
    <>
      <section className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}>OPERATIONS</p>
          <h1>Runs</h1>
          <p>Every attempt, decision, and failure—one traceable history.</p>
        </div>
        <div className={styles.summary} aria-label="Run summary">
          <div>
            <strong>{active}</strong>
            <span>Active</span>
          </div>
          <div>
            <strong>{review}</strong>
            <span>Needs review</span>
          </div>
          <div>
            <strong>{failed}</strong>
            <span>Failed</span>
          </div>
        </div>
      </section>

      <form className={styles.filters}>
        <label>
          Status
          <select name="status" defaultValue={filters.status ?? ""}>
            <option value="">All statuses</option>
            <option value="queued">Queued</option>
            <option value="running">Running</option>
            <option value="retrying">Retrying</option>
            <option value="review_required">Review required</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </label>
        <label>
          Task
          <input name="task" placeholder="extract-invoice" defaultValue={filters.task ?? ""} />
        </label>
        <label>
          Provider
          <input name="provider" placeholder="openai" defaultValue={filters.provider ?? ""} />
        </label>
        <label>
          Model
          <input name="model" placeholder="gpt-5.6-terra" defaultValue={filters.model ?? ""} />
        </label>
        <button type="submit">Apply filters</button>
        <Link href="/">Reset</Link>
      </form>

      {runs.length === 0 ? (
        <EmptyState title="No runs found">
          Queue an example with <code>pnpm --filter @relay-ai/example dev</code>, or clear the
          filters.
        </EmptyState>
      ) : (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Status</th>
                <th>Task</th>
                <th>Last model</th>
                <th>Attempts</th>
                <th>Duration</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run, index) => {
                const attempts = details[index]?.attempts ?? [];
                const last = attempts.at(-1);
                const duration =
                  run.startedAt &&
                  (run.completedAt ?? new Date()).getTime() - run.startedAt.getTime();
                return (
                  <tr key={run.id}>
                    <td>
                      <StatusPill status={run.status} />
                    </td>
                    <td>
                      <Link className={styles.runLink} href={`/runs/${run.id}`}>
                        <strong>{run.taskKey}</strong>
                        <span>{run.id}</span>
                      </Link>
                    </td>
                    <td>
                      {last ? (
                        <>
                          <strong>{last.model ?? "—"}</strong>
                          <span className={styles.subtle}>{last.provider}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>{attempts.length}</td>
                    <td>{formatDuration(duration)}</td>
                    <td title={run.createdAt.toISOString()}>{formatRelative(run.createdAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
