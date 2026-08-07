import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import {
  accept,
  redactSecrets,
  review,
  task,
  type TaskInput,
  type TaskOutput,
} from "../src/index.js";

describe("task", () => {
  it("applies safe operational defaults", () => {
    const definition = task({
      id: "classify-ticket",
      input: z.object({ text: z.string() }),
      output: z.object({ category: z.enum(["billing", "technical"]) }),
      run: async () => ({ category: "billing" as const }),
    });
    expect(definition.version).toBe("1");
    expect(definition.retry.attempts).toBe(3);
    expect(definition.telemetry).toEqual({ captureInput: false, captureOutput: false });
    expectTypeOf<TaskInput<typeof definition>>().toEqualTypeOf<{ text: string }>();
    expectTypeOf<TaskOutput<typeof definition>>().toEqualTypeOf<{
      category: "billing" | "technical";
    }>();
  });

  it("rejects invalid task ids and retry counts", () => {
    const base = {
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      run: () => ({ ok: true }),
    };
    expect(() => task({ id: "spaces are bad", ...base })).toThrow("Invalid task id");
    expect(() => task({ id: "valid", ...base, retry: { attempts: 0 } })).toThrow("retry.attempts");
  });

  it("creates evaluation decisions", () => {
    expect(review("low_confidence", 0.4)).toEqual({
      kind: "review",
      reason: "low_confidence",
      score: 0.4,
    });
    expect(accept(0.9)).toEqual({ kind: "accept", score: 0.9 });
  });
});

describe("redaction", () => {
  it("redacts secret-looking fields recursively", () => {
    expect(
      redactSecrets({ user: { ssn: "123", name: "A" }, apiKey: "secret", items: [{ token: "x" }] }),
    ).toEqual({
      user: { ssn: "[REDACTED]", name: "A" },
      apiKey: "[REDACTED]",
      items: [{ token: "[REDACTED]" }],
    });
  });
});
