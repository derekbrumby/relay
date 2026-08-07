import { describe, expect, it } from "vitest";
import { task } from "@relay-ai/core";
import { z } from "zod";
import { ProviderRegistry, ScriptedProvider, TaskRegistry } from "../src/index.js";

const definition = task({
  id: "registry-test",
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  run: () => ({ ok: true }),
});

describe("registries", () => {
  it("lists task versions and rejects duplicates", () => {
    const registry = new TaskRegistry([definition]);
    expect(registry.values()).toEqual([definition]);
    expect(TaskRegistry.key("registry-test", "1")).toBe("registry-test@1");
    expect(() => registry.register(definition)).toThrow("already registered");
  });

  it("validates provider/model references and provider uniqueness", () => {
    const provider = new ScriptedProvider("fake", [{ type: "text", value: "hello" }]);
    const registry = new ProviderRegistry([provider]);
    expect(registry.resolve("fake/model")).toEqual({ provider, model: "model" });
    expect(() => registry.resolve("missing-slash")).toThrow("provider/model");
    expect(() => registry.resolve("missing/model")).toThrow("No provider registered");
    expect(() => registry.register(provider)).toThrow("already registered");
  });

  it("supports deterministic text responses", async () => {
    const provider = new ScriptedProvider("fake", [{ type: "text", value: "hello" }]);
    await expect(provider.generateText({ model: "small", prompt: "hi" })).resolves.toMatchObject({
      value: "hello",
      provider: "fake",
      model: "small",
    });
  });
});
