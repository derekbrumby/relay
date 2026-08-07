import { describe, expect, it } from "vitest";
import {
  classifyFailure,
  RelayFailure,
  sanitizeErrorMessage,
  serializeFailure,
} from "../src/index.js";

describe("failure classification", () => {
  it("classifies rate limits and transient provider errors", () => {
    expect(classifyFailure({ status: 429, message: "slow down" }).kind).toBe("rate_limit");
    expect(classifyFailure({ status: 503, message: "down" }).kind).toBe("provider_error");
    expect(classifyFailure({ status: 408, message: "late" }).kind).toBe("timeout");
  });

  it("preserves typed failures and sanitizes serialization", () => {
    const failure = new RelayFailure({
      kind: "provider_error",
      retryable: true,
      message: "Bearer super-secret-token",
      details: { response: "must not persist" },
    });
    expect(classifyFailure(failure)).toBe(failure);
    expect(serializeFailure(failure)).toEqual({
      kind: "provider_error",
      retryable: true,
      message: "Bearer [REDACTED]",
    });
    expect(sanitizeErrorMessage("sk-proj-abcdefghijklmnop")).toBe("[REDACTED]");
  });
});
