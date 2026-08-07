# Relay

**Reliable execution for TypeScript AI tasks.**

AI calls fail in more ways than normal application code. Relay gives TypeScript applications durable execution, schema validation, typed retries, model fallbacks, OpenTelemetry, and human review without requiring a full workflow platform.

> LLM calls should not be treated like ordinary function calls.

Relay is a small, opinionated execution layer between application code and AI providers. Runs and every attempt are persisted in PostgreSQL, workers claim work safely with leases, and the local dashboard explains what happened without asking you to reconstruct it from logs.

## Why Relay?

```text
Application → typed task → PostgreSQL → leased worker → AI provider
                                      ↘ attempts, evals, traces → dashboard
```

- **Durable:** queued work and attempt history survive process crashes.
- **Explicit:** one state machine owns every legal run transition.
- **AI-aware:** schema failures, rate limits, timeouts, evaluation failures, and provider failures are different things.
- **Safe by default:** raw inputs and outputs never become trace attributes unless a task opts in.
- **Operable:** retry history, model fallback, token usage, cost estimates, and review decisions stay attached to the run.
- **TypeScript-native:** input and output types are inferred from Zod schemas.

Relay provides durable, at-least-once execution and task-scoped deduplication. It does **not** promise magically exactly-once external side effects. Keep payments, notifications, and other non-idempotent effects outside the task boundary.

## Quick start

Requirements: Node.js 22+, pnpm 10+, Docker.

```bash
pnpm install
docker compose up -d
cp .env.example .env
pnpm migrate
pnpm dev
```

In a second terminal, run the deterministic demo (no provider key required):

```bash
pnpm --filter @relay-ai/example demo
```

Open [http://localhost:3000](http://localhost:3000). The run shows malformed output, a timeout, and a successful fallback. Jaeger is at [http://localhost:16686](http://localhost:16686).

For real providers, set `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, then:

```bash
pnpm --filter @relay-ai/example dev -- invoice "Acme Inc. Total USD 1,234.50"
```

## Define a task

```ts
import { task } from "@relay-ai/core";
import { z } from "zod";

const Invoice = z.object({
  vendor: z.string(),
  total: z.number(),
  currency: z.string().length(3),
});

export const extractInvoice = task({
  id: "extract-invoice",
  version: "2",
  input: z.object({ text: z.string() }),
  output: Invoice,
  model: "anthropic/claude-sonnet-4-5",
  retry: { attempts: 3, backoff: "exponential" },
  fallback: { models: ["openai/gpt-5.6-terra"] },
  run: ({ input, ai }) =>
    ai.generateObject({
      model: "anthropic/claude-sonnet-4-5",
      prompt: `Extract invoice data:\n\n${input.text}`,
      schema: Invoice,
    }),
});
```

Queue it from application code:

```ts
const run = await relay.run(
  extractInvoice,
  { text },
  {
    idempotencyKey: `invoice:${invoiceId}`,
  },
);

const invoice = await run.result();
```

## Reliability features

| Concern     | Relay v0.1 behavior                                                              |
| ----------- | -------------------------------------------------------------------------------- |
| Validation  | Zod input and output validation, with schema failures in the failure taxonomy    |
| Retry       | Fixed, linear, or exponential backoff driven by failure kind                     |
| Fallback    | Primary-model attempts followed by ordered fallback models                       |
| Leasing     | PostgreSQL row locking, `SKIP LOCKED`, lease renewal, and expired-lease recovery |
| Idempotency | A task version and idempotency key resolve to one logical run                    |
| Evaluation  | Lightweight pass/fail scoring or explicit human escalation                       |
| Telemetry   | `relay.task → relay.attempt → ai.generate`, without prompts by default           |
| Privacy     | Configurable task redaction plus sanitized structured errors and logs            |

## Dashboard

The local Next.js dashboard includes:

- filterable runs by status, task, provider, and model;
- a run timeline with every validation, retry, fallback, and evaluation;
- token, duration, cost, prompt-version, task-version, and trace metadata;
- task-level run and success summaries;
- approve/reject controls for review-required runs.

The dashboard is intentionally local in v0.1 and has no authentication. Do not expose it directly to an untrusted network.

## Packages

| Package                        | Purpose                                                                  |
| ------------------------------ | ------------------------------------------------------------------------ |
| `@relay-ai/core`               | Task API, state machine, failure model, retry rules, privacy defaults    |
| `@relay-ai/runtime`            | Client, worker, registries, in-memory store, deterministic fake provider |
| `@relay-ai/postgres`           | Durable store, migrations, row leasing, recovery                         |
| `@relay-ai/provider-openai`    | OpenAI Responses API adapter                                             |
| `@relay-ai/provider-anthropic` | Anthropic Messages API adapter                                           |
| `@relay-ai/telemetry`          | OpenTelemetry spans and OTLP setup                                       |
| `@relay-ai/cli`                | Initialization, migration, worker, dashboard, and inspection commands    |

## Architecture

Relay is deliberately not a DAG engine. A task encapsulates one unreliable AI inference. The worker may execute that inference more than once, so application side effects must remain outside the task or be independently idempotent.

The architecture and tradeoffs are documented in [`docs/decisions`](docs/decisions), beginning with PostgreSQL durability, at-least-once execution, idempotency boundaries, provider abstraction, telemetry privacy, and worker leasing.

## Examples and documentation

- [Getting started](docs/guides/getting-started.md)
- [Tasks, retries, fallback, structured output, and review](docs/guides/tasks.md)
- [Idempotency and side-effect boundaries](docs/guides/idempotency.md)
- [Privacy and telemetry](docs/guides/privacy-and-telemetry.md)
- [Deployment](docs/guides/deployment.md)
- [Why AI tasks need different reliability semantics](docs/concepts/why-ai-tasks-need-different-reliability-semantics.md)
- [Architecture and invariants](docs/concepts/architecture.md)
- [60–90 second demo script](docs/demo-script.md)

Runnable task definitions live in `apps/example/src/tasks.ts`; standalone annotated examples are under `examples/`.

## Development

```bash
pnpm typecheck
pnpm test
pnpm test:integration  # Docker required
pnpm build
pnpm test:e2e         # PostgreSQL + seeded demo required
```

Changesets describe public package changes. CI runs type checks, unit tests, PostgreSQL integration tests, builds, and dashboard end-to-end tests.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Relay is licensed under MIT.
