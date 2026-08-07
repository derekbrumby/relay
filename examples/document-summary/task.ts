import { task } from "@relay-ai/core";
import { z } from "zod";

const Summary = z.object({ summary: z.string(), keyPoints: z.array(z.string()) });

export const summarize = task({
  id: "summarize-document",
  input: z.object({ text: z.string(), patientId: z.string() }),
  output: Summary,
  model: "openai/gpt-5.6-terra",
  timeoutMs: 30_000,
  telemetry: { captureInput: true, captureOutput: false },
  redact: ({ input }) => ({ characters: input.text.length, patientId: "[REDACTED]" }),
  run: ({ input, ai }) =>
    ai.generateObject({
      model: "openai/gpt-5.6-terra",
      prompt: `Summarize:\n${input.text}`,
      schema: Summary,
    }),
});
