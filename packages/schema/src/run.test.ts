import { describe, expect, it } from "vitest";
import { finalAttempts, passedOnRetry, rollupSuiteStatus, runHistory } from "./run";

const run = (id: string, status: string, attempt = 1, retryOfId: string | null = null) => ({
  id,
  status,
  attempt,
  retryOfId,
});

describe("suite retries", () => {
  it("counts each case by its last attempt", () => {
    const runs = [
      run("a1", "failed"),
      run("a2", "passed", 2, "a1"),
      run("b1", "passed"),
      run("c1", "error"),
      run("c2", "failed", 2, "c1"),
    ];
    expect(finalAttempts(runs).map((item) => item.id)).toEqual(["a2", "b1", "c2"]);
    expect(rollupSuiteStatus(finalAttempts(runs).map((item) => item.status))).toBe("failed");
  });

  it("passes a suite whose only failure passed on retry", () => {
    const runs = [run("a1", "failed"), run("a2", "passed", 2, "a1"), run("b1", "passed")];
    expect(rollupSuiteStatus(runs.map((item) => item.status))).toBe("failed");
    expect(rollupSuiteStatus(finalAttempts(runs).map((item) => item.status))).toBe("passed");
  });

  it("stays queued while a retry is waiting, instead of reporting the failure", () => {
    const runs = [run("a1", "failed"), run("a2", "queued", 2, "a1"), run("b1", "passed")];
    expect(rollupSuiteStatus(finalAttempts(runs).map((item) => item.status))).toBe("queued");
  });

  it("follows a chain of retries to the end", () => {
    const runs = [run("a1", "failed"), run("a2", "error", 2, "a1"), run("a3", "passed", 3, "a2")];
    expect(finalAttempts(runs).map((item) => item.id)).toEqual(["a3"]);
  });

  it("marks only a pass after an earlier attempt as flaky", () => {
    expect(passedOnRetry(run("a2", "passed", 2, "a1"))).toBe(true);
    expect(passedOnRetry(run("a1", "passed"))).toBe(false);
    expect(passedOnRetry(run("a2", "failed", 2, "a1"))).toBe(false);
    expect(passedOnRetry({ status: "passed" })).toBe(false);
  });
});

describe("runHistory", () => {
  it("counts each retried run once, skips unfinished runs, and lists oldest first", () => {
    const history = runHistory([
      { id: "r4", status: "running", createdAt: "2026-12-04T00:00:00Z" },
      { id: "r3b", status: "passed", createdAt: "2026-12-03T00:01:00Z", attempt: 2, retryOfId: "r3" },
      { id: "r3", status: "failed", createdAt: "2026-12-03T00:00:00Z" },
      { id: "r2", status: "error", createdAt: "2026-12-02T00:00:00Z" },
      { id: "r1", status: "passed", createdAt: "2026-12-01T00:00:00Z" },
      { id: "r0", status: "cancelled", createdAt: "2026-11-30T00:00:00Z" },
    ]);
    expect(history.points.map((point) => [point.id, point.flaky])).toEqual([
      ["r1", false],
      ["r2", false],
      ["r3b", true],
    ]);
    expect(history).toMatchObject({ passed: 2, finished: 3, rate: 67 });
    expect(runHistory([]).rate).toBeNull();
  });
});
