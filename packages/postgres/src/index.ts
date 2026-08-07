import { Pool, type PoolConfig } from "pg";
import { PostgresRunStore } from "./store.js";

export { migrate } from "./migrate.js";
export { PostgresRunStore } from "./store.js";

export function createPostgresStore(config: string | PoolConfig): PostgresRunStore {
  return new PostgresRunStore(
    new Pool(typeof config === "string" ? { connectionString: config } : config),
  );
}
