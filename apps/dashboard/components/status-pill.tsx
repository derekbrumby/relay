import type { RunStatus } from "@relay-ai/core";
import styles from "../app/dashboard.module.css";

const labels: Record<RunStatus, string> = {
  queued: "Queued",
  running: "Running",
  retrying: "Retrying",
  review_required: "Review",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelled: "Cancelled",
};

export function StatusPill({ status }: { status: RunStatus }) {
  return <span className={`${styles.status} ${styles[`status_${status}`]}`}>{labels[status]}</span>;
}
