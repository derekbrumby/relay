import Link from "next/link";
import styles from "./dashboard.module.css";

export default function NotFound() {
  return (
    <div className={styles.empty}>
      <div className={styles.emptyMark}>?</div>
      <h1>Run not found</h1>
      <p>The run ID is invalid or does not exist in this Relay database.</p>
      <Link href="/">Return to runs</Link>
    </div>
  );
}
