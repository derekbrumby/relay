import { describe, expect, it } from "vitest";
import { noopTelemetry } from "../src/index.js";

describe("noop telemetry", () => {
  it("preserves return values without exporting spans", async () => {
    await expect(
      noopTelemetry.withSpan("relay.task", {}, async (span) => {
        expect(span.traceId).toBe("");
        return 42;
      }),
    ).resolves.toBe(42);
  });
});
