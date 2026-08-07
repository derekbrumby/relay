# 60–90 second demo

1. Start `docker compose up -d` and `pnpm dev`. Open the Runs screen and Jaeger in adjacent tabs.
2. Run `pnpm --filter @relay-ai/example demo` (0–10s). A new `invoice-demo` run appears.
3. Open the run (10–25s). Point out task version, attempt count, token totals, and trace link.
4. Walk the timeline (25–50s): attempt one is a schema validation failure; attempt two is an intentional timeout; attempt three switches from the Anthropic-labelled primary to the OpenAI-labelled fallback and succeeds.
5. Open the trace (50–65s). Show `relay.task → relay.attempt → ai.generate` and note that the prompt is absent.
6. Open Review (65–80s). Show a low-confidence classification, approve it, and return to its audit history.
7. Close with the guarantee (80–90s): Relay makes retries explainable and durable, but preserves at-least-once semantics rather than claiming exactly-once side effects.

The demo uses `ScriptedProvider`, so it is deterministic, free, and safe to record. The same worker and persistence code execute real provider adapters.
