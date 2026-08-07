import { createPostgresStore, type PostgresRunStore } from "@relay-ai/postgres";

declare global {
  var __relayDashboardStore: PostgresRunStore | undefined;
}

export function getStore(): PostgresRunStore {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured");
  globalThis.__relayDashboardStore ??= createPostgresStore({
    connectionString: databaseUrl,
    max: 5,
    application_name: "relay-dashboard",
  });
  return globalThis.__relayDashboardStore;
}
