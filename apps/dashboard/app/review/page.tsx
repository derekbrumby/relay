import Link from "next/link";
import { EmptyState } from "../../components/empty-state";
import { StatusPill } from "../../components/status-pill";
import { getStore } from "../../lib/store";
import styles from "../dashboard.module.css";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const runs = await getStore().listRuns({ status: "review_required", limit: 100 });
  return (
    <>
      <section className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}>HUMAN-IN-THE-LOOP</p>
          <h1>Review queue</h1>
          <p>Approve model output, correct it, or reject the run with an auditable decision.</p>
        </div>
      </section>
      {!runs.length ? (
        <EmptyState title="Review queue is clear">
          Runs escalated with <code>review(reason)</code> will appear here.
        </EmptyState>
      ) : (
        <div className={styles.reviewGrid}>
          {runs.map((run) => (
            <article className={styles.reviewCard} key={run.id}>
              <header>
                <div>
                  <StatusPill status={run.status} />
                  <h2>{run.taskKey}</h2>
                  <Link href={`/runs/${run.id}`}>{run.id}</Link>
                </div>
                <time>{run.createdAt.toLocaleString()}</time>
              </header>
              <p className={styles.reviewReason}>{run.reviewReason}</p>
              <details>
                <summary>Inspect proposed output</summary>
                <pre>{JSON.stringify(run.output, null, 2)}</pre>
              </details>
              <div className={styles.reviewActions}>
                <form action={`/api/review/${run.id}`} method="post">
                  <input type="hidden" name="action" value="approve" />
                  <input type="hidden" name="output" value={JSON.stringify(run.output)} />
                  <button className={styles.approveButton}>Approve output</button>
                </form>
                <form action={`/api/review/${run.id}`} method="post">
                  <input type="hidden" name="action" value="reject" />
                  <label>
                    <span className="srOnly">Rejection reason</span>
                    <input
                      name="reason"
                      placeholder="Reason for rejection"
                      required
                      maxLength={500}
                    />
                  </label>
                  <button className={styles.rejectButton}>Reject</button>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
