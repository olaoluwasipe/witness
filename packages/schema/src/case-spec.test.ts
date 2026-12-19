import { describe, expect, it } from "vitest";
import { activeGuard, guardLabel, isOpenConditional, parseCheckPhrase, splitGuardPrefix, type StepGuard } from "./case-spec";
import { compilePromptToSpec, specToPrompt, type CasePrompt } from "./case-prompt";
import { rollupSuiteStatus } from "./run";

describe("parseCheckPhrase", () => {
  it.each([
    ["Accept cookies", { kind: "visible_text", texts: ["Accept cookies"] }],
    ["Accept cookies is visible", { kind: "visible_text", texts: ["Accept cookies"] }],
    ["the text Welcome back", { kind: "visible_text", texts: ["Welcome back"] }],
    ["user already exists", { kind: "visible_text", texts: ["user already exists"] }],
    ["Plan is Pro", { kind: "field_or_text", target: "Plan", value: "Pro" }],
    ["url /dashboard", { kind: "url", value: "/dashboard", match: "contains" }],
    ["url equals /dashboard", { kind: "url", value: "/dashboard", match: "equals" }],
    ["status 403 /api/admin", { kind: "http_status", status: 403, url: "/api/admin" }],
    ["status 201 post /api/deals", { kind: "http_status", status: 201, url: "/api/deals", method: "POST" }],
    ["count 0 Contacts", { kind: "element_count", target: "Contacts", count: 0 }],
    ["count 3 Delete as button", { kind: "element_count", target: "Delete", count: 3, as: "button" }],
  ])("%s", (phrase, expected) => {
    expect(parseCheckPhrase(phrase)).toEqual(expected);
  });

  it("rejects an empty check", () => {
    expect(() => parseCheckPhrase("   ")).toThrow("needs some text");
  });

  it("labels every kind the way it was written", () => {
    for (const phrase of ["Accept cookies", "Plan is Pro", "url equals /d", "status 201 POST /api/deals", "count 3 Delete as button"]) {
      expect(guardLabel(parseCheckPhrase(phrase))).toBe(phrase);
    }
  });
});

describe("splitGuardPrefix", () => {
  const jane: StepGuard = { kind: "visible_text", texts: ["Jane"] };

  it("splits If guards at a comma, colon, then, or the verb", () => {
    for (const line of ["If Jane, click Jane", "If Jane: click Jane", "If Jane then click Jane", "If Jane click Jane"]) {
      expect(splitGuardPrefix(line)).toEqual({ body: "click Jane", if: jane, lastIf: jane });
    }
  });

  it("turns Otherwise into the previous If as unless", () => {
    expect(splitGuardPrefix("Otherwise click New", jane)).toEqual({ body: "click New", unless: jane, lastIf: jane });
    expect(splitGuardPrefix("else, click New", jane)).toMatchObject({ unless: jane });
  });

  it("reads leading and trailing unless", () => {
    expect(splitGuardPrefix("Unless Jane, click New")).toMatchObject({ body: "click New", unless: jane });
    expect(splitGuardPrefix("click New unless Jane")).toMatchObject({ body: "click New", unless: jane });
  });

  it("leaves plain steps alone", () => {
    expect(splitGuardPrefix("2. click   Save")).toEqual({ body: "click Save", lastIf: undefined });
  });
});

describe("isOpenConditional", () => {
  it.each([
    ["If Accept cookies is visible", true],
    ["Otherwise", true],
    ["- else", true],
    ["If Jane, click Jane", false],
    ["Otherwise click Continue", false],
    ["click Save", false],
  ])("%s → %s", (line, open) => {
    expect(isOpenConditional(line)).toBe(open);
  });
});

describe("activeGuard", () => {
  it("drops guards left empty in the form", () => {
    expect(activeGuard({ kind: "visible_text", texts: [" "] })).toBeUndefined();
    expect(activeGuard({ kind: "field_or_text", target: "Plan", value: "" })).toBeUndefined();
    expect(activeGuard({ kind: "url", value: "", match: "contains" })).toBeUndefined();
    expect(activeGuard({ kind: "element_count", target: " ", count: 1 })).toBeUndefined();
    expect(activeGuard({ kind: "url", value: "/a", match: "contains" })).toEqual({ kind: "url", value: "/a", match: "contains" });
  });
});

describe("compilePromptToSpec", () => {
  const prompt: CasePrompt = {
    version: "1",
    where: { route: "/contacts" },
    when: { persona: "owner", fixtures: [{ kind: "contact", label: "Jane" }], severity: "high", folder: " CRM " },
    what: {
      title: "Open Jane",
      steps: [
        { intent: "click", target: "Jane", as: "any", if: { kind: "visible_text", texts: [""] } },
        { intent: "set", target: "Password", value: "hunter2", secret: true },
        {
          intent: "branch",
          check: { kind: "visible_text", texts: ["Saved"] },
          then: [{ intent: "navigate" }],
          else: [{ intent: "click", target: "Retry" }],
        },
      ],
      expects: [{ kind: "no_js_errors" }],
    },
  };

  it("adds an entry navigate, numbers steps, and drops empty fields", () => {
    expect(compilePromptToSpec(prompt)).toEqual({
      version: "1",
      title: "Open Jane",
      setup: { persona: "owner", fixtures: [{ kind: "contact", label: "Jane" }], severity: "high", folder: "CRM" },
      steps: [
        { id: "s0", intent: "navigate", route: "/contacts" },
        { id: "s1", intent: "click", target: "Jane" },
        { id: "s2", intent: "set", target: "Password", value: "hunter2", secret: true },
        {
          id: "s3",
          intent: "branch",
          check: { kind: "visible_text", texts: ["Saved"] },
          then: [{ id: "s1", intent: "navigate", route: "/contacts" }],
          else: [{ id: "s1", intent: "click", target: "Retry" }],
        },
      ],
      expects: [{ kind: "no_js_errors" }],
    });
  });

  it("does not add a navigate when the case has one", () => {
    const spec = compilePromptToSpec({
      ...prompt,
      what: { ...prompt.what, steps: [{ intent: "navigate", route: "/elsewhere" }] },
    });
    expect(spec.steps).toEqual([{ id: "s1", intent: "navigate", route: "/elsewhere" }]);
  });

  it("round-trips through specToPrompt", () => {
    const spec = compilePromptToSpec(prompt);
    expect(compilePromptToSpec(specToPrompt(spec))).toEqual(spec);
  });
});

describe("rollupSuiteStatus", () => {
  it.each([
    [[], "queued"],
    [["passed", "running", "failed"], "running"],
    [["passed", "queued"], "queued"],
    [["passed", "error"], "failed"],
    [["passed", "failed", "cancelled"], "failed"],
    [["passed", "cancelled"], "cancelled"],
    [["passed", "passed"], "passed"],
  ])("%j → %s", (statuses, expected) => {
    expect(rollupSuiteStatus(statuses)).toBe(expected);
  });
});
