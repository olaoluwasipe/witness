import { describe, expect, it } from "vitest";
import { casePromptSchema, compilePromptToSpec, retargetPromptStep } from "./index";

const prompt = casePromptSchema.parse({
  version: "1",
  where: { route: "/login" },
  when: { fixtures: [] },
  what: {
    title: "Sign in",
    steps: [
      { intent: "set", target: "Email", value: "a@b.c" },
      { intent: "click", target: "Log in" },
      {
        intent: "branch",
        check: { kind: "visible_text", texts: ["Two-factor"] },
        then: [{ intent: "click", target: "Log in" }],
        else: [],
      },
    ],
    expects: [],
  },
});

describe("retargetPromptStep", () => {
  it("changes the step the run reported", () => {
    const next = retargetPromptStep(prompt, "s2", "Log in", "Sign in");
    expect(next?.what.steps[1]).toMatchObject({ target: "Sign in" });
    // The branch's own "Log in" (also s1 inside its branch) is left alone.
    expect((next?.what.steps[2] as { then: Array<{ target: string }> }).then[0]?.target).toBe("Log in");
    expect(prompt.what.steps[1]).toMatchObject({ target: "Log in" });
  });

  it("uses the compiled ids, so the run's step id matches", () => {
    const spec = compilePromptToSpec(prompt);
    const clickId = spec.steps.find((step) => step.intent === "click")?.id;
    expect(clickId).toBe("s2");
  });

  it("reaches a step inside a branch by its id and old target", () => {
    const next = retargetPromptStep(prompt, "s1", "Log in", "Continue");
    expect(next?.what.steps[0]).toMatchObject({ target: "Email" });
    expect((next?.what.steps[2] as { then: Array<{ target: string }> }).then[0]?.target).toBe("Continue");
  });

  it("returns null when the case no longer has that step", () => {
    expect(retargetPromptStep(prompt, "s2", "Sign in", "Log in")).toBeNull();
    expect(retargetPromptStep(prompt, "s9", "Log in", "Sign in")).toBeNull();
  });
});
