# Getting started

## 1. Start local infrastructure

```bash
pnpm install
docker compose up -d
cp .env.example .env
pnpm migrate
```

PostgreSQL stores task, run, attempt, evaluation, and review records. Jaeger receives OTLP traces.

## 2. Start Relay

```bash
pnpm dev
```

`relay dev` checks the database, runs migrations, starts a worker, and launches the dashboard at `http://localhost:3000`.

## 3. Run the provider-free demo

```bash
pnpm --filter @relay-ai/example demo
```

The scripted primary returns malformed data, then times out. The fallback returns a valid invoice. Inspect the three attempts in the dashboard.

## 4. Run a real task

Set a provider key in `.env`, start Relay, and enqueue:

```bash
pnpm --filter @relay-ai/example dev -- classification "I cannot sign in after changing my email"
```

The command prints a run ID and dashboard URL. The worker process, not the application command, owns provider credentials and execution.

For a separate project, install `@relay-ai/core` and `@relay-ai/cli`, then run `npx relay init`. The generated config contains only the database URL, task registry, provider registry, and telemetry toggle—the basic path has four concepts.
