import { describe, expect, it } from "vitest";
import { parseStepLines, parseStructuredEnglish, tryParseStructuredEnglish, waitTarget } from "./case-english";
import { promptToSourceEnglish, type CasePrompt } from "./case-prompt";
import { parseCaseCsvRecords, SAMPLE_CASES_CSV } from "./case-csv";

const HELLO = `Case: hello
Where: /fixtures/hello.html
When: anonymous visitor
What:
  1. navigate /fixtures/hello.html
  2. click Say hello
Expect:
  - Sees Hello from WitnessAI
  - no js errors`;

function stepsOf(steps: string) {
  return parseStructuredEnglish(`Case: c\nWhat:\n${steps}\nExpect: done`).what.steps;
}

describe("parseStructuredEnglish", () => {
  it("parses the hello case into Where / When / What / Expect", () => {
    expect(parseStructuredEnglish(HELLO)).toEqual({
      version: "1",
      where: { route: "/fixtures/hello.html" },
      when: { persona: "anonymous visitor", fixtures: [] },
      what: {
        title: "hello",
        steps: [
          { intent: "navigate", route: "/fixtures/hello.html" },
          { intent: "click", target: "Say hello" },
        ],
        expects: [{ kind: "visible_text", texts: ["Hello from WitnessAI"] }, { kind: "no_js_errors" }],
      },
    });
  });

  it("accepts CRLF line endings and a byte-order mark", () => {
    const crlf = `﻿${HELLO.replace(/\n/g, "\r\n")}`;
    expect(parseStructuredEnglish(crlf)).toEqual(parseStructuredEnglish(HELLO));
  });

  it("maps verb synonyms to intents", () => {
    expect(stepsOf("- open /a\n- press Go\n- fill Name = Ada\n- select Plan Pro\n- save\n- wait 500\n- assert Done")).toEqual([
      { intent: "navigate", route: "/a" },
      { intent: "click", target: "Go" },
      { intent: "set", target: "Name", value: "Ada" },
      { intent: "choose", target: "Plan", value: "Pro" },
      { intent: "submit" },
      { intent: "wait", target: "500", value: "500" },
      { intent: "assert", target: "Done" },
    ]);
  });

  it("reads hover steps, and writes them back the same way", () => {
    expect(stepsOf("- hover over Products\n- hover Account as button\n- point to Help\n- click Pricing")).toEqual([
      { intent: "hover", target: "Products" },
      { intent: "hover", target: "Account", as: "button" },
      { intent: "hover", target: "Help" },
      { intent: "click", target: "Pricing" },
    ]);
    const prompt = parseStructuredEnglish("Case: Menu\nWhere: /\nWhat:\n  - hover Products\n  - click Pricing");
    expect(parseStructuredEnglish(promptToSourceEnglish(prompt)).what.steps).toEqual(prompt.what.steps);
  });

  it("splits `choose A x and B y` into one step per field", () => {
    expect(stepsOf("- choose Type Virtual and Agent Bob")).toEqual([
      { intent: "choose", target: "Type", value: "Virtual" },
      { intent: "choose", target: "Agent", value: "Bob" },
    ]);
  });

  it("reads `as <kind>` on a target", () => {
    expect(stepsOf("- set Email as textbox = a@b.co")).toEqual([
      { intent: "set", target: "Email", value: "a@b.co", as: "textbox" },
    ]);
  });

  it("splits When into persona; timing; fixtures", () => {
    const prompt = parseStructuredEnglish(
      "Case: c\nWhen: owner; tomorrow 10:00; contact: Jane, listing Flat 4\nWhat: click A",
    );
    expect(prompt.when).toEqual({
      persona: "owner",
      timing: "tomorrow 10:00",
      fixtures: [
        { kind: "contact", label: "Jane" },
        { kind: "listing", label: "Flat 4" },
      ],
    });
  });

  it("takes the route from the first navigate when Where is missing", () => {
    expect(parseStructuredEnglish("Case: c\nWhat:\n- open /contacts\n- click New").where.route).toBe("/contacts");
  });

  it("turns expect phrases into checks", () => {
    const prompt = parseStructuredEnglish(
      'Case: c\nWhat: click A\nExpect:\n- shows "Saved" and "Done"\n- Type is Virtual\n- url /done\n- status 403 /api/admin\n- count 0 Contacts',
    );
    expect(prompt.what.expects).toEqual([
      { kind: "visible_text", texts: ["Saved", "Done"] },
      { kind: "field_or_text", target: "Type", value: "Virtual" },
      { kind: "url", value: "/done", match: "contains" },
      { kind: "http_status", status: 403, url: "/api/admin" },
      { kind: "element_count", target: "Contacts", count: 0 },
    ]);
  });

  // Regression: stripping one quote from each end turned `"Saved" and "Done"` into " and ".
  it("keeps several quoted phrases and unwraps a single one", () => {
    const expects = (line: string) => parseStructuredEnglish(`Case: c\nWhat: click A\nExpect: ${line}`).what.expects;
    expect(expects('Reads "Saved" and "Done"')).toEqual([{ kind: "visible_text", texts: ["Saved", "Done"] }]);
    expect(expects('"Welcome back, Ada"')).toEqual([{ kind: "visible_text", texts: ["Welcome back, Ada"] }]);
  });

  it("defaults to no_js_errors when nothing is expected", () => {
    expect(parseStructuredEnglish("Case: c\nWhat: click A").what.expects).toEqual([{ kind: "no_js_errors" }]);
  });

  it("explains what is missing", () => {
    expect(() => parseStructuredEnglish("   ")).toThrow("Paste an English test case");
    expect(() => parseStructuredEnglish("What: click A")).toThrow("needs a Case title");
    expect(() => parseStructuredEnglish("Case: c\nWhere: /a")).toThrow("at least one step");
    expect(() => stepsOf("- dance wildly")).toThrow(/Unknown step "dance wildly"/);
    expect(tryParseStructuredEnglish("What: click A")).toBeNull();
  });
});

describe("conditional steps in English", () => {
  const acceptGuard = { kind: "visible_text", texts: ["Accept cookies"] };

  it("guards a step with a leading If and the next with Otherwise", () => {
    expect(stepsOf("1. If Jane is visible, click Jane\n2. Otherwise click Add contact")).toEqual([
      { intent: "click", target: "Jane", if: { kind: "visible_text", texts: ["Jane"] } },
      { intent: "click", target: "Add contact", unless: { kind: "visible_text", texts: ["Jane"] } },
    ]);
  });

  it("joins an If or Otherwise header with the action on the next line", () => {
    expect(stepsOf("If Accept cookies is visible\nclick Accept cookies\nOtherwise\nclick Continue")).toEqual([
      { intent: "click", target: "Accept cookies", if: acceptGuard },
      { intent: "click", target: "Continue", unless: acceptGuard },
    ]);
  });

  // Regression: any step after an inline Otherwise threw "uses Otherwise but no previous If step".
  it("keeps parsing steps after an Otherwise step", () => {
    expect(stepsOf("1. If Jane is visible, click Jane\n2. Otherwise click Add contact\n3. click Save")).toEqual([
      { intent: "click", target: "Jane", if: { kind: "visible_text", texts: ["Jane"] } },
      { intent: "click", target: "Add contact", unless: { kind: "visible_text", texts: ["Jane"] } },
      { intent: "click", target: "Save" },
    ]);
    expect(stepsOf("If Accept cookies is visible\nclick Accept cookies\nOtherwise\nclick Continue\nclick Save")).toEqual([
      { intent: "click", target: "Accept cookies", if: acceptGuard },
      { intent: "click", target: "Continue", unless: acceptGuard },
      { intent: "click", target: "Save" },
    ]);
  });

  it("rejects Otherwise with no If before it", () => {
    expect(() => stepsOf("- Otherwise click Continue")).toThrow("no previous If step");
  });

  it("reads suffix guards", () => {
    expect(stepsOf("- click Save unless Saved\n- click Accept if Accept cookies")).toEqual([
      { intent: "click", target: "Save", unless: { kind: "visible_text", texts: ["Saved"] } },
      { intent: "click", target: "Accept", if: acceptGuard },
    ]);
  });

  it("builds an If block from Yes: / No: arms", () => {
    expect(stepsOf("- navigate /dash\n- If Accept cookies\n- Yes: click Accept cookies\n- No: click Continue")).toEqual([
      { intent: "navigate", route: "/dash" },
      {
        intent: "branch",
        check: acceptGuard,
        then: [{ intent: "click", target: "Accept cookies" }],
        else: [{ intent: "click", target: "Continue" }],
      },
    ]);
  });

  it("nests If blocks and multi-line arms", () => {
    const steps = parseStepLines([
      "If user already exists",
      "Yes:",
      "Open /contacts",
      "If Jane",
      "Yes: click Jane",
      "No: click New",
      "No:",
      "Open /activities",
      "Assert logged",
    ]);
    expect(steps).toEqual([
      {
        intent: "branch",
        check: { kind: "visible_text", texts: ["user already exists"] },
        then: [
          { intent: "navigate", route: "/contacts" },
          {
            intent: "branch",
            check: { kind: "visible_text", texts: ["Jane"] },
            then: [{ intent: "click", target: "Jane" }],
            else: [{ intent: "click", target: "New" }],
          },
        ],
        else: [
          { intent: "navigate", route: "/activities" },
          { intent: "assert", target: "logged" },
        ],
      },
    ]);
  });
});

describe("English generated from a case", () => {
  const records = parseCaseCsvRecords(SAMPLE_CASES_CSV);

  it.each(records.map((record) => [record.externalId, record] as const))(
    "%s parses back to the same case",
    (_id, record) => {
      expect(parseStructuredEnglish(promptToSourceEnglish(record.prompt))).toEqual(record.prompt);
    },
  );

  // Regression: the generator wrote `When: persona; timing; fixtures; severity; category; folder`
  // but the parser only read three parts, so Turn into steps turned severity, category, and
  // folder into fixtures (and never wrote Use saved login at all).
  it("keeps every When field, including ones the one-line form would misread", () => {
    const prompt: CasePrompt = {
      version: "1",
      where: { route: "/deals" },
      when: {
        persona: "account manager",
        timing: "business hours",
        fixtures: [
          { kind: "contact", label: "Jane Doe" },
          { kind: "pipeline", label: "Q3: enterprise" },
        ],
        useSavedLogin: false,
        severity: "blocker",
        category: "tenant",
        folder: "Deals / Pipeline",
        viewport: "iphone-13",
      },
      what: {
        title: "Move a deal",
        steps: [{ intent: "navigate", route: "/deals" }],
        expects: [{ kind: "no_js_errors" }],
      },
    };
    const english = promptToSourceEnglish(prompt);
    expect(english).toContain("When:\n  Persona: account manager\n  Timing: business hours\n  Fixture: contact: Jane Doe");
    expect(parseStructuredEnglish(english)).toEqual(prompt);
  });

  it("omits When when the case has no preconditions", () => {
    const english = promptToSourceEnglish({ ...records[0]!.prompt, when: { fixtures: [] } });
    expect(english).not.toContain("When:");
  });
});

describe("When fields in English", () => {
  const when = (lines: string) => parseStructuredEnglish(`Case: c\n${lines}\nWhat: click A`).when;

  it("reads labeled lines with or without a When: header", () => {
    const expected = {
      persona: "owner",
      fixtures: [{ kind: "contact", label: "Jane" }],
      severity: "high",
      folder: "RBAC",
      useSavedLogin: true,
    };
    expect(when("When:\n- Persona: owner\n- Fixture: contact: Jane\n- Severity: HIGH\n- Folder: RBAC\n- Saved login: yes")).toEqual(expected);
    expect(when("Persona: owner\nFixtures: contact: Jane\nSeverity: high\nFolder: RBAC\nUse saved login: on")).toEqual(expected);
  });

  it("still reads the one-line form, with labeled lines taking precedence", () => {
    expect(when("When: owner; tomorrow 10:00; contact: Jane\nTiming: today\nFixture: listing: Flat 4")).toEqual({
      persona: "owner",
      timing: "today",
      fixtures: [
        { kind: "contact", label: "Jane" },
        { kind: "listing", label: "Flat 4" },
      ],
    });
  });

  it("explains a bad severity or saved-login value", () => {
    expect(() => when("Severity: critical")).toThrow('Severity must be blocker, high, medium (got "critical")');
    expect(() => when("Saved login: maybe")).toThrow('Saved login must be on or off (got "maybe")');
  });
});

describe("wait steps", () => {
  it("waits for the text after 'for'", () => {
    expect(waitTarget("for Nothing has been changed yet")).toBe("Nothing has been changed yet");
    expect(waitTarget("For 2s")).toBe("2s");
    expect(waitTarget("Saved")).toBe("Saved");
  });
});
