import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Pool } from "pg";

export async function migrate(pool: Pool, migrationsDirectory?: string): Promise<string[]> {
  const directory =
    migrationsDirectory ?? join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");
  await pool.query(`
    CREATE TABLE IF NOT EXISTS relay_migrations (
      name text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const files = (await readdir(directory)).filter((file) => file.endsWith(".sql")).sort();
  const applied: string[] = [];
  for (const file of files) {
    const existing = await pool.query<{ name: string }>(
      "SELECT name FROM relay_migrations WHERE name = $1",
      [file],
    );
    if (existing.rowCount) continue;
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(await readFile(join(directory, file), "utf8"));
      await client.query("INSERT INTO relay_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [
        file,
      ]);
      await client.query("COMMIT");
      applied.push(file);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return applied;
}
