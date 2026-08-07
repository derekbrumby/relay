import { task } from "@relay-ai/core";
import { z } from "zod";

const Result = z.object({
  category: z.enum(["billing", "bug", "account", "other"]),
  confidence: z.number().min(0).max(1),
});

export const classifyTicket = task({
  id: "classify-ticket",
  input: z.object({ text: z.string() }),
  output: Result,
  model: "openai/gpt-5.6-terra",
  run: ({ input, ai }) =>
    ai.generateObject({
      model: "openai/gpt-5.6-terra",
      prompt: `Classify:\n${input.text}`,
      schema: Result,
    }),
  evaluate: ({ output }) => ({
    passed: output.confidence >= 0.8,
    score: output.confidence,
    reason: output.confidence < 0.8 ? "confidence_below_threshold" : undefined,
  }),
});
