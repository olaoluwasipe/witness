import { describe, expect, it } from "vitest";
import { suiteSummaryMarkdown, suiteSummaryMarker, type SuiteSummaryInput } from "./suite-summary";

const base: SuiteSummaryInput = {
  id: "suite-1",
  status: "failed",
  webUrl: "https://witness.example/products/p1",
  baseUrl: "https://preview.example",
  cases: [
    { externalId: "flaky-home", title: "Flaky home", status: "passed", attempt: 2, flaky: true },
    { externalId: "broken-page", title: "Broken | page", status: "failed", attempt: 2 },
    { externalId: null, title: "Hello", status: "passed", attempt: 1 },
  ],
  failures: [
    {
      externalId: "broken-page",
      title: "Broken | page",
      status: "failed",
      problemNote: "Failed at step 2",
      failingStepIndex: 1,
      failingStepError: "locator.waitFor: Timeout 12000ms\n  waiting for text Ready",
      consoleErrorCount: 2,
      networkFailureCount: 0,
    },
  ],
  flaky: [{ externalId: "flaky-home", title: "Flaky home", attempts: 2 }],
};

describe("suiteSummaryMarkdown", () => {
  const markdown = suiteSummaryMarkdown(base, { productId: "p1" });

  it("leads with the marker and the result", () => {
    expect(markdown.startsWith(`${suiteSummaryMarker("p1")}\n❌ **Witness: 1 of 3 cases failed**`)).toBe(true);
    expect(markdown).toContain("1 passed only on retry (flaky) · against https://preview.example");
  });

  it("lists failures with the failing step on one line, escaping table pipes", () => {
    expect(markdown).toContain(
      "- Broken \\| page `broken-page`: step 2, locator.waitFor: Timeout 12000ms waiting for text Ready (2 console errors)",
    );
  });

  it("lists flaky cases and every case with its attempts", () => {
    expect(markdown).toContain("- Flaky home `flaky-home`: passed on attempt 2");
    expect(markdown).toContain("| Flaky home `flaky-home` | ✅ passed (flaky) | 2 |");
    expect(markdown).toContain("| Hello | ✅ passed | 1 |");
    expect(markdown).toContain("[Open in Witness](https://witness.example/products/p1)");
  });

  it("keeps a passing suite short", () => {
    const passed = suiteSummaryMarkdown({
      ...base,
      status: "passed",
      baseUrl: null,
      cases: [{ externalId: "a", title: "A", status: "passed" }],
      failures: [],
      flaky: [],
    });
    expect(passed.startsWith("✅ **Witness: 1 of 1 cases passed**\n\n<details>")).toBe(true);
    expect(passed).not.toContain("Failures");
  });

  it("adds watch links and a thumbnail when runs are shared", () => {
    const linked = suiteSummaryMarkdown(
      {
        ...base,
        failures: base.failures.map((failure) => ({ ...failure, runId: "r-broken" })),
        flaky: [{ runId: "r-flaky", externalId: "flaky-home", title: "Flaky home", attempts: 2 }],
      },
      {
        links: {
          "r-broken": { url: "https://w.example/share/wsh_a", thumbnailUrl: "https://w.example/api/share/wsh_a/thumbnail" },
          "r-flaky": { url: "https://w.example/share/wsh_b" },
        },
      },
    );
    expect(linked).toContain("(2 console errors) · [▶ watch](https://w.example/share/wsh_a)");
    expect(linked).toContain(
      '<a href="https://w.example/share/wsh_a"><img src="https://w.example/api/share/wsh_a/thumbnail" width="360" alt="Broken | page, step 2"></a>',
    );
    expect(linked).toContain("passed on attempt 2 · [▶ watch](https://w.example/share/wsh_b)");
  });

  it("says when the suite is still going", () => {
    expect(suiteSummaryMarkdown({ ...base, status: "running" })).toContain("⏳ running **Witness suite running**");
  });
});
