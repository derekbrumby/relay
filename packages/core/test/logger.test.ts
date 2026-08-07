import { describe, expect, it } from "vitest";
import { createJsonLogger, noopLogger } from "../src/index.js";

describe("structured logger", () => {
  it("writes each level as redacted JSON", () => {
    const lines: string[] = [];
    const logger = createJsonLogger((line) => lines.push(line));
    logger.debug("debug.event");
    logger.info("info.event", { token: "secret", runId: "run_1" });
    logger.warn("warn.event");
    logger.error("error.event");
    expect(lines).toHaveLength(4);
    expect(JSON.parse(lines[1]!)).toMatchObject({
      level: "info",
      event: "info.event",
      token: "[REDACTED]",
      runId: "run_1",
    });
  });

  it("provides a silent logger", () => {
    expect(() => {
      noopLogger.debug("a");
      noopLogger.info("b");
      noopLogger.warn("c");
      noopLogger.error("d");
    }).not.toThrow();
  });
});
