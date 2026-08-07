import { review, task } from "@relay-ai/core";
import { z } from "zod";

const Decision = z.object({
  recommendation: z.enum(["allow", "deny"]),
  confidence: z.number().min(0).max(1),
});

export const recommend = task({
  id: "recommend-decision",
  input: z.object({ facts: z.string() }),
  output: Decision,
  model: "openai/gpt-5.6-terra",
  run: ({ input, ai }) =>
    ai.generateObject({ model: "openai/gpt-5.6-terra", prompt: input.facts, schema: Decision }),
  evaluate: ({ output }) =>
    output.confidence < 0.7
      ? review("low_confidence", output.confidence)
      : { passed: true, score: output.confidence },
});
