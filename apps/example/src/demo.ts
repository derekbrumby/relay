import { review, task } from "@relay-ai/core";
import { createPostgresStore, migrate } from "@relay-ai/postgres";
import { ProviderRegistry, RelayClient, RelayWorker, ScriptedProvider } from "@relay-ai/runtime";
import { z } from "zod";

const Invoice = z.object({ vendor: z.string(), total: z.number(), currency: z.string() });
const demo = task({
  id: "invoice-demo",
  version: "1",
  input: z.object({ text: z.string() }),
  output: Invoice,
  model: "anthropic/demo-sonnet",
  retry: { attempts: 2, backoff: { type: "fixed", initialMs: 0 } },
  fallback: { models: ["openai/demo-gpt"] },
  run: ({ ai }) =>
    ai.generateObject({ model: "anthropic/demo-sonnet", prompt: "extract", schema: Invoice }),
});

const Classification = z.object({ category: z.string(), confidence: z.number() });
const reviewDemo = task({
  id: "classification-review-demo",
  input: z.object({ text: z.string() }),
  output: Classification,
  model: "fake/reviewer",
  retry: { attempts: 1 },
  run: ({ ai }) =>
    ai.generateObject({ model: "fake/reviewer", prompt: "classify", schema: Classification }),
  evaluate: ({ output }) =>
    output.confidence < 0.7
      ? review("confidence_below_threshold", output.confidence)
      : { passed: true },
});

const store = createPostgresStore(
  process.env.DATABASE_URL ?? "postgres://relay:relay@localhost:5432/relay",
);
try {
  await migrate(store.pool);
  const relay = new RelayClient(store);
  const worker = new RelayWorker({
    store,
    tasks: [demo],
    providers: new ProviderRegistry([
      new ScriptedProvider("anthropic", [
        { type: "object", value: { vendor: "Malformed" } },
        { type: "failure", kind: "timeout", message: "Intentional demo timeout" },
      ]),
      new ScriptedProvider("openai", [
        { type: "object", value: { vendor: "Acme Inc.", total: 1234.5, currency: "USD" } },
      ]),
    ]),
  });
  const handle = await relay.run(demo, { text: "Acme Inc. USD 1,234.50" });
  for (let index = 0; index < 10; index += 1) {
    const processed = await worker.processOne();
    const current = await handle.inspect();
    if (["succeeded", "failed", "cancelled", "review_required"].includes(current.status)) break;
    if (!processed) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const details = await store.getRunDetails(handle.id);
  const reviewHandle = await new RelayClient(store).run(reviewDemo, {
    text: "Ambiguous billing question",
  });
  const reviewWorker = new RelayWorker({
    store,
    tasks: [reviewDemo],
    providers: new ProviderRegistry([
      new ScriptedProvider("fake", [
        { type: "object", value: { category: "billing", confidence: 0.42 } },
      ]),
    ]),
  });
  await reviewWorker.processOne();
  process.stdout.write(
    `${JSON.stringify(details, null, 2)}\nOpen http://localhost:3000/runs/${handle.id}\nReview http://localhost:3000/review (${reviewHandle.id})\n`,
  );
} finally {
  await store.close();
}
