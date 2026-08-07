#!/usr/bin/env node
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createJsonLogger } from "@relay-ai/core";
import { createPostgresStore, migrate } from "@relay-ai/postgres";
import { ProviderRegistry, RelayWorker } from "@relay-ai/runtime";
import { initializeOpenTelemetry, noopTelemetry } from "@relay-ai/telemetry";
import { createJiti } from "jiti";
import { Pool } from "pg";
import type { RelayConfig } from "./config.js";

const HELP = `Relay — reliable execution for TypeScript AI tasks

Usage:
  relay init
  relay migrate
  relay worker
  relay dashboard
  relay dev
  relay runs list [--status <status>] [--task <task>]
  relay runs inspect <run-id>
`;

async function main(): Promise<void> {
  const [command, subcommand, value, ...rest] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(HELP);
    return;
  }
  if (command === "init") return init();

  const config = await loadConfig();
  const databaseUrl = config.databaseUrl ?? process.env.DATABASE_URL;
  if (!databaseUrl)
    throw new Error("DATABASE_URL is required. Run `relay init` for an example configuration.");

  if (command === "migrate") {
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      await pool.query("SELECT 1");
      const applied = await migrate(pool);
      process.stdout.write(
        applied.length ? `Applied: ${applied.join(", ")}\n` : "Database is up to date.\n",
      );
    } finally {
      await pool.end();
    }
    return;
  }
  if (command === "worker") return runWorker(config, databaseUrl);
  if (command === "dashboard") return runDashboard(config, databaseUrl);
  if (command === "dev") return runDev(config, databaseUrl);
  if (command === "runs" && subcommand === "list")
    return listRuns(databaseUrl, [value, ...rest].filter(Boolean) as string[]);
  if (command === "runs" && subcommand === "inspect" && value)
    return inspectRun(databaseUrl, value);
  throw new Error(`Unknown command.\n\n${HELP}`);
}

async function loadConfig(): Promise<RelayConfig> {
  const explicit = process.env.RELAY_CONFIG;
  const configPath = explicit
    ? resolve(process.cwd(), explicit)
    : findUp("relay.config.ts", process.cwd());
  if (!configPath)
    throw new Error(`Relay config not found from ${process.cwd()}. Run \`relay init\`.`);
  const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false });
  return (await jiti.import(configPath, { default: true })) as RelayConfig;
}

function findUp(filename: string, start: string): string | undefined {
  let current = start;
  while (true) {
    const candidate = join(current, filename);
    if (existsSync(candidate)) return candidate;
    const parent = resolve(current, "..");
    if (parent === current) return undefined;
    current = parent;
  }
}

async function init(): Promise<void> {
  const configPath = resolve("relay.config.ts");
  const envPath = resolve(".env.example");
  const taskPath = resolve("relay.tasks.ts");
  await writeNew(
    configPath,
    `import { defineConfig } from "@relay-ai/cli";
import { createOpenAIProvider } from "@relay-ai/provider-openai";
import { exampleTask } from "./relay.tasks.js";

export default defineConfig({
  databaseUrl: process.env.DATABASE_URL,
  tasks: [exampleTask],
  providers: [createOpenAIProvider()],
  telemetry: { enabled: true },
});
`,
  );
  await writeNew(
    taskPath,
    `import { task } from "@relay-ai/core";
import { z } from "zod";

const Output = z.object({ answer: z.string() });

export const exampleTask = task({
  id: "example",
  input: z.object({ question: z.string() }),
  output: Output,
  model: "openai/gpt-5.6-terra",
  run: ({ input, ai }) => ai.generateObject({
    model: "openai/gpt-5.6-terra",
    prompt: input.question,
    schema: Output,
  }),
});
`,
  );
  await writeNew(
    envPath,
    "DATABASE_URL=postgres://relay:relay@localhost:5432/relay\nOPENAI_API_KEY=\nOTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces\n",
  );
  process.stdout.write("Created relay.config.ts, relay.tasks.ts, and .env.example.\n");
}

async function writeNew(path: string, content: string): Promise<void> {
  try {
    await writeFile(path, content, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    process.stdout.write(`Skipped existing ${path}.\n`);
  }
}

async function runWorker(
  config: RelayConfig,
  databaseUrl: string,
  signal?: AbortSignal,
): Promise<void> {
  const store = createPostgresStore(databaseUrl);
  await migrate(store.pool);
  const sdk = config.telemetry?.enabled
    ? initializeOpenTelemetry({
        ...(config.telemetry.endpoint === undefined ? {} : { endpoint: config.telemetry.endpoint }),
        ...(config.telemetry.serviceName === undefined
          ? {}
          : { serviceName: config.telemetry.serviceName }),
      })
    : undefined;
  const worker = new RelayWorker({
    store,
    tasks: config.tasks,
    providers: new ProviderRegistry(config.providers),
    logger: config.logger ?? createJsonLogger(),
    telemetry: sdk?.telemetry ?? noopTelemetry,
    ...(config.worker?.leaseMs === undefined ? {} : { leaseMs: config.worker.leaseMs }),
    ...(config.worker?.pollIntervalMs === undefined
      ? {}
      : { pollIntervalMs: config.worker.pollIntervalMs }),
  });
  const abort = new AbortController();
  const stop = () => abort.abort();
  signal?.addEventListener("abort", stop, { once: true });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    await worker.start(abort.signal);
  } finally {
    await store.close();
    await sdk?.shutdown();
  }
}

async function runDashboard(config: RelayConfig, databaseUrl: string): Promise<void> {
  const child = dashboardProcess(config, databaseUrl);
  await waitForChild(child);
}

async function runDev(config: RelayConfig, databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("SELECT 1");
    await migrate(pool);
  } finally {
    await pool.end();
  }
  const dashboard = dashboardProcess(config, databaseUrl);
  const abort = new AbortController();
  const stop = () => {
    abort.abort();
    dashboard.kill("SIGTERM");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.stdout.write(`Relay dashboard: http://localhost:${config.dashboard?.port ?? 3000}\n`);
  await Promise.race([runWorker(config, databaseUrl, abort.signal), waitForChild(dashboard)]);
  stop();
}

function dashboardProcess(config: RelayConfig, databaseUrl: string): ChildProcess {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  return spawn(
    command,
    ["--filter", "@relay-ai/dashboard", "dev", "--port", String(config.dashboard?.port ?? 3000)],
    {
      cwd: findRepoRoot(),
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: databaseUrl },
    },
  );
}

function findRepoRoot(): string {
  let current = process.cwd();
  while (!existsSync(join(current, "pnpm-workspace.yaml"))) {
    const parent = resolve(current, "..");
    if (parent === current) throw new Error("Could not locate the Relay workspace root");
    current = parent;
  }
  return current;
}

async function waitForChild(child: ChildProcess): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    child.once("exit", (code) =>
      code === 0 || code === null
        ? resolvePromise()
        : reject(new Error(`Process exited with ${code}`)),
    );
    child.once("error", reject);
  });
}

async function listRuns(databaseUrl: string, args: string[]): Promise<void> {
  const store = createPostgresStore(databaseUrl);
  try {
    const statusIndex = args.indexOf("--status");
    const taskIndex = args.indexOf("--task");
    const rows = await store.listRuns({
      ...(statusIndex >= 0 && args[statusIndex + 1]
        ? { status: args[statusIndex + 1] as any }
        : {}),
      ...(taskIndex >= 0 && args[taskIndex + 1] ? { task: args[taskIndex + 1] } : {}),
    });
    console.table(
      rows.map((run) => ({
        id: run.id,
        status: run.status,
        task: `${run.taskKey}@${run.taskVersion}`,
        created: run.createdAt.toISOString(),
      })),
    );
  } finally {
    await store.close();
  }
}

async function inspectRun(databaseUrl: string, id: string): Promise<void> {
  const store = createPostgresStore(databaseUrl);
  try {
    const details = await store.getRunDetails(id);
    if (!details) throw new Error(`Run ${id} was not found`);
    process.stdout.write(`${JSON.stringify(details, null, 2)}\n`);
  } finally {
    await store.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

export * from "./config.js";
