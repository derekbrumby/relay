import { describe, expect, it } from "vitest";
import { review, task } from "@relay-ai/core";
import { z } from "zod";
import {
  InMemoryRunStore,
  ProviderRegistry,
  RelayClient,
  RelayWorker,
  ScriptedProvider,
} from "../src/index.js";

const Invoice = z.object({ vendor: z.string(), total: z.number(), currency: z.string() });

describe("Relay runtime", () => {
  it("deduplicates submissions with the same task-scoped idempotency key", async () => {
    const store = new InMemoryRunStore();
    const definition = task({
      id: "extract-invoice",
      input: z.object({ text: z.string() }),
      output: Invoice,
      model: "fake/model",
      run: ({ ai }) =>
        ai.generateObject({ model: "fake/model", prompt: "extract", schema: Invoice }),
    });
    const client = new RelayClient(store);
    const first = await client.run(definition, { text: "one" }, { idempotencyKey: "invoice:1" });
    const second = await client.run(
      definition,
      { text: "different" },
      { idempotencyKey: "invoice:1" },
    );
    expect(second.id).toBe(first.id);
    expect((await store.listRuns()).length).toBe(1);
  });

  it("preserves failed attempts and falls back after primary retries", async () => {
    const store = new InMemoryRunStore();
    const definition = task({
      id: "extract-invoice",
      version: "2",
      input: z.object({ text: z.string() }),
      output: Invoice,
      model: "anthropic/sonnet",
      retry: { attempts: 2, backoff: { type: "fixed", initialMs: 0 } },
      fallback: { models: ["openai/gpt"] },
      run: ({ ai }) =>
        ai.generateObject({
          model: "anthropic/sonnet",
          prompt: "extract",
          schema: Invoice,
        }),
    });
    const providers = new ProviderRegistry([
      new ScriptedProvider("anthropic", [
        { type: "object", value: { vendor: "broken" } },
        { type: "failure", kind: "timeout", message: "provider timed out" },
      ]),
      new ScriptedProvider("openai", [
        { type: "object", value: { vendor: "Acme", total: 12.5, currency: "USD" } },
      ]),
    ]);
    const client = new RelayClient(store);
    const worker = new RelayWorker({ store, tasks: [definition], providers, workerId: "test" });
    const handle = await client.run(definition, { text: "invoice" });

    expect(await worker.processOne()).toBe(true);
    expect(await worker.processOne()).toBe(true);
    expect(await worker.processOne()).toBe(true);
    await expect(handle.result()).resolves.toEqual({
      vendor: "Acme",
      total: 12.5,
      currency: "USD",
    });

    const details = await store.getRunDetails(handle.id);
    expect(
      details?.attempts.map(({ status, provider, model }) => ({ status, provider, model })),
    ).toEqual([
      { status: "validation_failed", provider: "anthropic", model: "sonnet" },
      { status: "timed_out", provider: "anthropic", model: "sonnet" },
      { status: "succeeded", provider: "openai", model: "gpt" },
    ]);
  });

  it("routes an evaluation decision to human review and supports approval", async () => {
    const store = new InMemoryRunStore();
    const Output = z.object({ category: z.string(), confidence: z.number() });
    const definition = task({
      id: "classify-ticket",
      input: z.object({ text: z.string() }),
      output: Output,
      model: "fake/model",
      run: ({ ai }) =>
        ai.generateObject({ model: "fake/model", prompt: "classify", schema: Output }),
      evaluate: ({ output }) =>
        output.confidence < 0.7 ? review("low_confidence") : { passed: true },
    });
    const providers = new ProviderRegistry([
      new ScriptedProvider("fake", [
        { type: "object", value: { category: "billing", confidence: 0.4 } },
      ]),
    ]);
    const client = new RelayClient(store);
    const worker = new RelayWorker({ store, tasks: [definition], providers });
    const handle = await client.run(definition, { text: "help" });
    await worker.processOne();
    expect((await handle.inspect()).status).toBe("review_required");

    await client.runs.approve(
      handle.id,
      { category: "billing", confidence: 1 },
      "reviewer@example.com",
    );
    await expect(handle.result()).resolves.toEqual({ category: "billing", confidence: 1 });
    expect(
      (await store.getRunDetails(handle.id))?.reviewEvents.map((event) => event.action),
    ).toEqual(["requested", "approved"]);
  });

  it("recovers an expired worker lease and closes the abandoned attempt", async () => {
    const store = new InMemoryRunStore();
    await store.enqueueRun({ taskKey: "job", taskVersion: "1", input: {} });
    const run = await store.claimNextRun("dead-worker", 1);
    await store.startAttempt(run!.id, 1, "fake", "model");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await store.recoverExpiredLeases()).toBe(1);
    const details = await store.getRunDetails(run!.id);
    expect(details?.status).toBe("queued");
    expect(details?.attempts[0]?.status).toBe("timed_out");
  });
});
