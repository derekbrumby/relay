import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { providerContractTests } from "../../runtime/test/provider-contract.js";
import { createOpenAIProvider } from "../src/index.js";

providerContractTests("OpenAI", () =>
  createOpenAIProvider({
    apiKey: "contract-key",
    fetch: (async (_url, init) => {
      const request = JSON.parse(init?.body as string);
      const value = request.text ? '{"answer":"hello"}' : "hello";
      return new Response(
        JSON.stringify({
          id: "resp_contract",
          output_text: value,
          usage: { input_tokens: 2, output_tokens: 1 },
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  }),
);

describe("OpenAI provider", () => {
  it("uses Responses structured outputs without storing requests", async () => {
    const request = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: "resp_1",
            output_text: '{"category":"billing"}',
            usage: { input_tokens: 10, output_tokens: 4 },
          }),
          { status: 200 },
        ),
    );
    const provider = createOpenAIProvider({
      apiKey: "sk-secret-value",
      fetch: request as typeof fetch,
    });
    const result = await provider.generateObject({
      model: "gpt-test",
      prompt: "classify",
      schema: z.object({ category: z.string() }),
    });
    expect(result.value).toEqual({ category: "billing" });
    const init = request.mock.calls[0]![1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.store).toBe(false);
    expect(body.text.format.type).toBe("json_schema");
    expect(JSON.stringify(body)).not.toContain("sk-secret-value");
  });

  it("classifies rate-limit responses", async () => {
    const provider = createOpenAIProvider({
      apiKey: "secret",
      fetch: vi.fn(
        async () => new Response(JSON.stringify({ error: { message: "slow" } }), { status: 429 }),
      ) as typeof fetch,
    });
    await expect(provider.generateText({ model: "gpt", prompt: "hello" })).rejects.toMatchObject({
      kind: "rate_limit",
      retryable: true,
    });
  });
});
