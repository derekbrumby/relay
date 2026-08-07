import { task } from "@relay-ai/core";
import { z } from "zod";

const Invoice = z.object({ vendor: z.string(), total: z.number(), currency: z.string().length(3) });
const prompt = {
  id: "invoice-extraction",
  version: "3",
  render: ({ text }: { text: string }) => `Extract invoice fields:\n${text}`,
};

export const extractInvoice = task({
  id: "extract-invoice",
  version: "2",
  input: z.object({ text: z.string() }),
  output: Invoice,
  model: "anthropic/claude-sonnet-4-5",
  prompt,
  retry: { attempts: 3, backoff: "exponential" },
  fallback: { models: ["openai/gpt-5.6-terra"] },
  run: ({ input, ai }) =>
    ai.generateObject({
      model: "anthropic/claude-sonnet-4-5",
      prompt: prompt.render(input),
      schema: Invoice,
    }),
});
