import { defineConfig } from "@relay-ai/cli";
import { createAnthropicProvider } from "@relay-ai/provider-anthropic";
import { createOpenAIProvider } from "@relay-ai/provider-openai";
import { demoTasks } from "./apps/example/src/tasks.js";

export default defineConfig({
  databaseUrl: process.env.DATABASE_URL ?? "postgres://relay:relay@localhost:5432/relay",
  tasks: demoTasks,
  providers: [createOpenAIProvider(), createAnthropicProvider()],
  worker: { leaseMs: 30_000, pollIntervalMs: 250 },
  dashboard: { port: 3000 },
  telemetry: {
    enabled: Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT),
    endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
    serviceName: "relay-worker",
  },
});
