import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import styles from "./dashboard.module.css";

export const metadata: Metadata = {
  title: "Relay",
  description: "Reliable AI task execution",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className={styles.header}>
          <div className={styles.headerInner}>
            <Link href="/" className={styles.brand} aria-label="Relay runs">
              <span className={styles.logo}>R</span>
              <span>Relay</span>
              <span className={styles.localBadge}>LOCAL</span>
            </Link>
            <nav aria-label="Primary navigation">
              <Link href="/">Runs</Link>
              <Link href="/tasks">Tasks</Link>
              <Link href="/review">Review</Link>
            </nav>
            <a
              className={styles.traceLink}
              href="http://localhost:16686"
              target="_blank"
              rel="noreferrer"
            >
              Traces ↗
            </a>
          </div>
        </header>
        <main className={styles.main}>{children}</main>
      </body>
    </html>
  );
}
