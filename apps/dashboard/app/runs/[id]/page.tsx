import Link from "next/link";
import { notFound } from "next/navigation";
import { StatusPill } from "../../../components/status-pill";
import { formatCost, formatDuration, formatTokens } from "../../../lib/format";
import { getStore } from "../../../lib/store";
import styles from "../../dashboard.module.css";

export const dynamic = "force-dynamic";

export default async function RunDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^run_[a-z0-9]+$/i.test(id)) notFound();
  const details = await getStore().getRunDetails(id);
  if (!details) notFound();
  const totalTokens = details.attempts.reduce(
    (sum, attempt) => sum + (attempt.usage?.inputTokens ?? 0) + (attempt.usage?.outputTokens ?? 0),
    0,
  );
  const totalCost = details.attempts.reduce(
    (sum, attempt) => sum + (attempt.estimatedCost ?? 0),
    0,
  );

  return (
    <>
      <Link className={styles.back} href="/">
        ← All runs
      </Link>
      <section className={styles.detailHeading}>
        <div>
          <p className={styles.eyebrow}>TASK EXECUTION</p>
          <h1>{details.taskKey}</h1>
          <code>{details.id}</code>
        </div>
        <StatusPill status={details.status} />
      </section>

      <section className={styles.metricGrid} aria-label="Run metadata">
        <div>
          <span>Task version</span>
          <strong>{details.taskVersion}</strong>
        </div>
        <div>
          <span>Prompt</span>
          <strong>{details.promptId ? `${details.promptId}@${details.promptVersion}` : "—"}</strong>
        </div>
        <div>
          <span>Total tokens</span>
          <strong>{totalTokens.toLocaleString()}</strong>
        </div>
        <div>
          <span>Estimated cost</span>
          <strong>{formatCost(totalCost || undefined)}</strong>
        </div>
        <div>
          <span>Attempts</span>
          <strong>{details.attempts.length}</strong>
        </div>
        <div>
          <span>Trace</span>
          <strong>
            {details.traceId ? (
              <a
                href={`http://localhost:16686/trace/${details.traceId}`}
                target="_blank"
                rel="noreferrer"
              >
                Open trace ↗
              </a>
            ) : (
              "—"
            )}
          </strong>
        </div>
      </section>

      {details.failure && (
        <aside className={styles.failureBox}>
          <div>
            <span>LAST FAILURE</span>
            <strong>{details.failure.kind.replaceAll("_", " ")}</strong>
          </div>
          <p>{details.failure.message}</p>
        </aside>
      )}
      {details.reviewReason && (
        <aside className={styles.reviewBox}>
          <div>
            <span>REVIEW REQUIRED</span>
            <strong>{details.reviewReason}</strong>
          </div>
          <Link href="/review">Open review queue →</Link>
        </aside>
      )}

      <section className={styles.section}>
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>EXECUTION TIMELINE</p>
            <h2>Attempts</h2>
          </div>
          <span>{details.attempts.length} total</span>
        </div>
        <ol className={styles.timeline}>
          <li className={styles.timelineQueued}>
            <span className={styles.timelineNode}>✓</span>
            <div>
              <strong>Queued</strong>
              <small>{details.createdAt.toLocaleString()}</small>
            </div>
          </li>
          {details.attempts.map((attempt) => (
            <li key={attempt.id} className={styles[`attempt_${attempt.status}`]}>
              <span className={styles.timelineNode}>
                {attempt.status === "succeeded" ? "✓" : attempt.status === "running" ? "…" : "×"}
              </span>
              <div className={styles.attemptCard}>
                <header>
                  <div>
                    <span>ATTEMPT {attempt.attemptNumber}</span>
                    <h3>{attempt.model ?? "Application code"}</h3>
                    <p>{attempt.provider ?? "relay"}</p>
                  </div>
                  <strong>{attempt.status.replaceAll("_", " ")}</strong>
                </header>
                <dl>
                  <div>
                    <dt>Duration</dt>
                    <dd>{formatDuration(attempt.latencyMs)}</dd>
                  </div>
                  <div>
                    <dt>Tokens</dt>
                    <dd>{formatTokens(attempt.usage?.inputTokens, attempt.usage?.outputTokens)}</dd>
                  </div>
                  <div>
                    <dt>Cost</dt>
                    <dd>{formatCost(attempt.estimatedCost)}</dd>
                  </div>
                </dl>
                {attempt.error && (
                  <p className={styles.attemptError}>
                    <b>{attempt.error.kind.replaceAll("_", " ")}</b> — {attempt.error.message}
                  </p>
                )}
                {details.evaluations
                  .filter((evaluation) => evaluation.attemptId === attempt.id)
                  .map((evaluation) => (
                    <p className={styles.evaluation} key={evaluation.id}>
                      {evaluation.reviewRequired
                        ? "Human review"
                        : evaluation.passed
                          ? "Evaluation passed"
                          : "Evaluation failed"}
                      {evaluation.reason ? ` · ${evaluation.reason}` : ""}
                      {evaluation.score === undefined ? "" : ` · ${evaluation.score.toFixed(2)}`}
                    </p>
                  ))}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.section}>
        <div className={styles.sectionHeading}>
          <div>
            <p className={styles.eyebrow}>AUDIT</p>
            <h2>Review events</h2>
          </div>
        </div>
        {details.reviewEvents.length ? (
          <ul className={styles.auditList}>
            {details.reviewEvents.map((event) => (
              <li key={event.id}>
                <strong>{event.action}</strong>
                <span>{event.actor ?? "system"}</span>
                <time>{event.createdAt.toLocaleString()}</time>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>No review events for this run.</p>
        )}
      </section>
    </>
  );
}
