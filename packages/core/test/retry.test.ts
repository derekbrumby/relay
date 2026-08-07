import { describe, expect, it } from "vitest";
import { computeBackoffMs, modelForAttempt, shouldRetry } from "../src/index.js";

describe("retry policy", () => {
  it("calculates fixed, linear and bounded exponential backoff", () => {
    expect(computeBackoffMs(3, "fixed")).toBe(500);
    expect(computeBackoffMs(3, "linear")).toBe(1_500);
    expect(computeBackoffMs(3, "exponential")).toBe(2_000);
    expect(computeBackoffMs(20, { type: "exponential", initialMs: 100, maxMs: 5_000 })).toBe(5_000);
  });

  it("adds bounded jitter only when requested", () => {
    expect(computeBackoffMs(2, { type: "fixed", jitter: true }, () => 0)).toBe(250);
    expect(computeBackoffMs(2, { type: "fixed", jitter: true }, () => 1)).toBe(500);
  });

  it("uses failure taxonomy and total model plan", () => {
    expect(shouldRetry("timeout", 2, { attempts: 3 }, 1)).toBe(true);
    expect(shouldRetry("application_error", 1, { attempts: 3 }, 1)).toBe(false);
    expect(shouldRetry("timeout", 4, { attempts: 3 }, 1)).toBe(false);
  });

  it("retries the primary before selecting fallbacks", () => {
    expect(modelForAttempt("anthropic/sonnet", ["openai/gpt"], 2, 1)).toBe("anthropic/sonnet");
    expect(modelForAttempt("anthropic/sonnet", ["openai/gpt"], 2, 2)).toBe("anthropic/sonnet");
    expect(modelForAttempt("anthropic/sonnet", ["openai/gpt"], 2, 3)).toBe("openai/gpt");
  });
});
