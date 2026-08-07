import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { providerContractTests } from "../../runtime/test/provider-contract.js";
import { createAnthropicProvider } from "../src/index.js";

providerContractTests("Anthropic", () =>
  createAnthropicProvider({
    apiKey: "contract-key",
    fetch: (async (_url, init) => {
      const request = JSON.parse(init?.body as string);
      const value = request.output_config ? '{"answer":"hello"}' : "hello";
      return new Response(
        JSON.stringify({
          id: "msg_contract",
          model: "contract-model",
          content: [{ type: "text", text: value }],
          usage: { input_tokens: 2, output_tokens: 1 },
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  }),
);

describe("Anthropic provider", () => {
  it("requests structured output and maps token usage", async () => {
    const request = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: "msg_1",
            model: "claude-test",
            content: [{ type: "text", text: '{"category":"technical"}' }],
            usage: { input_tokens: 8, output_tokens: 3 },
          }),
          { status: 200 },
        ),
    );
    const provider = createAnthropicProvider({ apiKey: "test", fetch: request as typeof fetch });
    const result = await provider.generateObject({
      model: "claude-test",
      prompt: "classify",
      schema: z.object({ category: z.string() }),
    });
    expect(result.value).toEqual({ category: "technical" });
    expect(result.usage).toEqual({ inputTokens: 8, outputTokens: 3 });
    const body = JSON.parse((request.mock.calls[0]![1] as RequestInit).body as string);
    expect(body.output_config.format.type).toBe("json_schema");
  });
});
