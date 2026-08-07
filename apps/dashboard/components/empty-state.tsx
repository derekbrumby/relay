import styles from "../app/dashboard.module.css";

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={styles.empty}>
      <div className={styles.emptyMark}>R</div>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
