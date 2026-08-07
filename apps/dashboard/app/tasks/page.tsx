import Link from "next/link";
import { getStore } from "../../lib/store";
import styles from "../dashboard.module.css";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const runs = await getStore().listRuns({ limit: 500 });
  const grouped = new Map<string, typeof runs>();
  for (const run of runs)
    grouped.set(`${run.taskKey}@${run.taskVersion}`, [
      ...(grouped.get(`${run.taskKey}@${run.taskVersion}`) ?? []),
      run,
    ]);
  return (
    <>
      <section className={styles.pageHeading}>
        <div>
          <p className={styles.eyebrow}>CATALOG</p>
          <h1>Tasks</h1>
          <p>Versioned task definitions observed by this Relay database.</p>
        </div>
      </section>
      <div className={styles.taskGrid}>
        {[...grouped.entries()].map(([key, taskRuns]) => {
          const [taskKey, version] = key.split("@");
          const succeeded = taskRuns.filter((run) => run.status === "succeeded").length;
          return (
            <article className={styles.taskCard} key={key}>
              <span>v{version}</span>
              <h2>{taskKey}</h2>
              <dl>
                <div>
                  <dt>Total runs</dt>
                  <dd>{taskRuns.length}</dd>
                </div>
                <div>
                  <dt>Success rate</dt>
                  <dd>{taskRuns.length ? Math.round((succeeded / taskRuns.length) * 100) : 0}%</dd>
                </div>
                <div>
                  <dt>Last run</dt>
                  <dd>{taskRuns[0]?.createdAt.toLocaleString()}</dd>
                </div>
              </dl>
              <Link href={`/?task=${encodeURIComponent(taskKey ?? "")}`}>View runs →</Link>
            </article>
          );
        })}
      </div>
    </>
  );
}
