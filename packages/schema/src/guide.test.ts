import { describe, expect, it } from "vitest";
import { guideClip, guideFromRun, guideSentenceSchema, guideHighlight, guideMarkdown, guideSentence, guideSentenceHtml } from "./guide";
import type { CaseSpecStep } from "./case-spec";

const steps: CaseSpecStep[] = [
  { id: "s1", intent: "navigate", route: "/" },
  { id: "s2", intent: "set", target: "Full name", value: "Ada" },
  { id: "s3", intent: "set", target: "Password", value: "enc.v1.x", secret: true },
  { id: "s4", intent: "choose", target: "Team size", value: "11-50", as: "select" },
  { id: "s5", intent: "wait", value: "500" },
  {
    id: "b1",
    intent: "branch",
    check: { kind: "visible", target: "Cookie banner" } as never,
    then: [{ id: "s6", intent: "click", target: "Accept", as: "button" }],
    else: [],
  },
  { id: "s7", intent: "click", target: "Pricing", as: "link" },
  { id: "s8", intent: "assert", target: "Team plan" },
];

const run = (ids: Array<string | null>, failAt = -1) =>
  ids.map((stepId, index) => ({ index, stepId, ok: index !== failAt, screenshot: `shot-${index}` }));

describe("guide", () => {
  it("writes one plain sentence per step and hides secrets", () => {
    expect(guideSentence(steps[0]!)).toBe("Open the home page.");
    expect(guideSentence(steps[1]!)).toBe("Enter **Ada** in **Full name**.");
    expect(guideSentence(steps[2]!)).toBe("Enter your **Password**.");
    expect(guideSentence(steps[3]!)).toBe("Choose **11-50** in **Team size**.");
    expect(guideSentence(steps[4]!)).toBeNull();
    expect(guideSentence(steps[6]!)).toBe("Click the **Pricing** link.");
    expect(guideSentence(steps[7]!)).toBe("You should see **Team plan**.");
  });

  it("follows the run: branch arms it took, each step once, stopping at a failure", () => {
    const guide = guideFromRun({ steps }, run(["setup", "s1", "s2", "s3", "s4", "s5", "s6", "s6", "s7", "s8", "expect-1"] as Array<string | null>));
    expect(guide.map((step) => step.text)).toEqual([
      "Open the home page.",
      "Enter **Ada** in **Full name**.",
      "Enter your **Password**.",
      "Choose **11-50** in **Team size**.",
      "Click **Accept**.",
      "Click the **Pricing** link.",
      "You should see **Team plan**.",
    ]);
    expect(guide[4]).toMatchObject({ number: 5, screenshot: "shot-6" });
    expect(guideFromRun({ steps }, run(["s1", "s2", "s7"], 2)).map((step) => step.number)).toEqual([1, 2]);
  });

  it("uses sentences people rewrote, by step id, and ignores ones for steps that are gone", () => {
    const guide = guideFromRun({ steps }, run(["s1", "s2"]), { s2: "Type **Ada** as your full name.", gone: "Old step." });
    expect(guide.map((step) => [step.stepId, step.text, step.edited])).toEqual([
      ["s1", "Open the home page.", false],
      ["s2", "Type **Ada** as your full name.", true],
    ]);
    expect(guideFromRun({ steps }, run(["s1"]), "not a map")[0]!.text).toBe("Open the home page.");
    expect(guideSentenceSchema.parse("  Two\n lines  ")).toBe("Two lines");
    expect(guideSentenceSchema.safeParse("   ").success).toBe(false);
  });

  it("exports Markdown and safe HTML", () => {
    const md = guideMarkdown({ title: "Book a demo", product: "Acme", steps: guideFromRun({ steps }, run(["s1", "s2"])) });
    expect(md).toBe("# Book a demo\n\n_Acme_\n\n1. Open the home page.\n2. Enter **Ada** in **Full name**.\n");
    expect(guideSentenceHtml("Click **<b>x</b>**.")).toBe("Click <strong>&lt;b&gt;x&lt;/b&gt;</strong>.");
  });

  it("turns a target box into a padded highlight, and skips opening a page", () => {
    const box = { x: 100, y: 200, width: 188, height: 38, viewportWidth: 1000, viewportHeight: 500 };
    expect(guideHighlight(box)).toEqual({ left: 9.4, top: 38.8, width: 20, height: 10 });
    expect(guideHighlight({ ...box, x: -20, width: 30 })).toEqual({ left: 0, top: 38.8, width: 1.6, height: 10 });
    expect(guideHighlight({ x: 1 })).toBeNull();
    expect(guideHighlight(undefined)).toBeNull();
    const guide = guideFromRun(
      { steps: [steps[0]!, steps[1]!] },
      [
        { index: 0, stepId: "s1", ok: true, screenshot: "a", box },
        { index: 1, stepId: "s2", ok: true, screenshot: "b", box },
      ],
    );
    expect(guide.map((step) => step.highlight)).toEqual([null, { left: 9.4, top: 38.8, width: 20, height: 10 }]);
  });
});

describe("guideClip", () => {
  it("pads a step's video times and keeps clips at least a second long", () => {
    expect(guideClip(5_000, 7_000)).toEqual({ startMs: 4_700, endMs: 7_700 });
    expect(guideClip(100, 150)).toEqual({ startMs: 0, endMs: 1_000 });
    expect(guideClip(null, 2_000)).toBeNull();
    expect(guideClip(3_000, 1_000)).toBeNull();
  });
});
