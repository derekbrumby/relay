import { describe, expect, it } from "vitest";
import {
  InvalidRunTransitionError,
  assertTransition,
  canTransition,
  isTerminalStatus,
  transition,
} from "../src/index.js";

describe("run state machine", () => {
  it.each([
    ["queued", "running"],
    ["running", "retrying"],
    ["retrying", "running"],
    ["running", "review_required"],
    ["review_required", "succeeded"],
    ["running", "succeeded"],
    ["running", "failed"],
  ] as const)("allows %s -> %s", (from, to) => expect(canTransition(from, to)).toBe(true));

  it.each(["succeeded", "failed", "cancelled"] as const)(
    "does not allow terminal %s to restart",
    (status) => {
      expect(() => assertTransition(status, "running")).toThrow(InvalidRunTransitionError);
      expect(isTerminalStatus(status)).toBe(true);
    },
  );

  it("returns an immutable-style updated record", () => {
    const original = { status: "queued" as const, id: "run_1" };
    const updated = transition(original, "running");
    expect(updated).toEqual({ status: "running", id: "run_1" });
    expect(original.status).toBe("queued");
  });
});
