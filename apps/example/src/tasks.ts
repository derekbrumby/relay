import { review, task } from "@relay-ai/core";
import { z } from "zod";

export const Invoice = z.object({
  vendor: z.string(),
  total: z.number().nonnegative(),
  currency: z.string().length(3),
});

const invoicePrompt = {
  id: "invoice-extraction",
  version: "3",
  render: ({ text }: { text: string }) =>
    `Extract the vendor, total, and ISO 4217 currency from this invoice:\n\n${text}`,
};

export const extractInvoice = task({
  id: "extract-invoice",
  version: "2",
  input: z.object({ text: z.string().min(1) }),
  output: Invoice,
  model: `anthropic/${process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5"}`,
  prompt: invoicePrompt,
  retry: { attempts: 3, backoff: { type: "exponential", initialMs: 500, maxMs: 30_000 } },
  fallback: { models: [`openai/${process.env.OPENAI_MODEL ?? "gpt-5.6-terra"}`] },
  run: ({ input, ai }) =>
    ai.generateObject({
      model: `anthropic/${process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5"}`,
      prompt: invoicePrompt.render(input),
      schema: Invoice,
      schemaName: "invoice",
    }),
});

const Classification = z.object({
  category: z.enum(["billing", "bug", "account", "other"]),
  confidence: z.number().min(0).max(1),
});

export const classifyTicket = task({
  id: "classify-ticket",
  input: z.object({ text: z.string().min(1) }),
  output: Classification,
  model: `openai/${process.env.OPENAI_MODEL ?? "gpt-5.6-terra"}`,
  run: ({ input, ai }) =>
    ai.generateObject({
      model: `openai/${process.env.OPENAI_MODEL ?? "gpt-5.6-terra"}`,
      prompt: `Classify this support ticket and estimate confidence:\n\n${input.text}`,
      schema: Classification,
      schemaName: "ticket_classification",
    }),
  evaluate: ({ output }) =>
    output.confidence < 0.7
      ? review("confidence_below_threshold", output.confidence)
      : { passed: true, score: output.confidence },
});

const Summary = z.object({ summary: z.string(), keyPoints: z.array(z.string()).max(10) });

export const summarizeDocument = task({
  id: "summarize-document",
  input: z.object({
    title: z.string(),
    text: z.string().min(1),
    ownerEmail: z.string().email().optional(),
  }),
  output: Summary,
  model: `openai/${process.env.OPENAI_MODEL ?? "gpt-5.6-terra"}`,
  timeoutMs: 30_000,
  telemetry: { captureInput: false, captureOutput: false },
  redact: ({ input }) => ({
    title: input.title,
    textLength: input.text.length,
    ownerEmail: "[REDACTED]",
  }),
  run: ({ input, ai }) =>
    ai.generateObject({
      model: `openai/${process.env.OPENAI_MODEL ?? "gpt-5.6-terra"}`,
      prompt: `Summarize ${input.title}. Return a concise summary and key points.\n\n${input.text}`,
      schema: Summary,
      schemaName: "document_summary",
    }),
});

export const demoTasks = [extractInvoice, classifyTicket, summarizeDocument] as const;
