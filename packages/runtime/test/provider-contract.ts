import type { AIProvider } from "@relay-ai/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";

export function providerContractTests(name: string, createProvider: () => AIProvider): void {
  describe(`${name} provider contract`, () => {
    it("returns normalized text results with provider and model attribution", async () => {
      const provider = createProvider();
      const result = await provider.generateText({ model: "contract-model", prompt: "Say hello" });
      expect(result.value).toBe("hello");
      expect(result.provider).toBe(provider.id);
      expect(result.model).toBeTruthy();
      expect(result.usage).toMatchObject({
        inputTokens: expect.any(Number),
        outputTokens: expect.any(Number),
      });
    });

    it("returns an object that satisfies the caller's schema", async () => {
      const provider = createProvider();
      const schema = z.object({ answer: z.string() });
      const result = await provider.generateObject({
        model: "contract-model",
        prompt: "Answer",
        schema,
      });
      expect(result.value).toEqual({ answer: "hello" });
      expect(schema.safeParse(result.value).success).toBe(true);
    });
  });
}
