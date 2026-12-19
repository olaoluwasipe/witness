import { isBranchStep, type CaseSpecStep } from "./case-spec";

/**
 * Cases as docs: turn a run's steps into a how-to guide (one plain sentence and the screenshot
 * taken at that step). Names are **bold**; secret values never appear.
 */
export type GuideRunStep = {
  index: number;
  /** The case step id the run step came from (Step.intent). */
  stepId: string | null;
  ok: boolean;
  screenshot: string | null;
};

export type GuideStep = { number: number; text: string; screenshot: string | null; runStepIndex: number };

function bold(value: string) {
  return `**${value.replace(/\*\*/g, "").trim()}**`;
}

/** One sentence for a case step, or null for steps a reader doesn't do (waits, branches). */
export function guideSentence(step: CaseSpecStep): string | null {
  if (isBranchStep(step)) {
    return null;
  }
  const target = step.target?.trim();
  const value = step.value?.trim();
  switch (step.intent) {
    case "navigate": {
      const route = step.route?.trim() || "/";
      return route === "/" ? "Open the home page." : `Open ${bold(route)}.`;
    }
    case "click":
      if (!target) return null;
      if (step.as === "link") return `Click the ${bold(target)} link.`;
      if (step.as === "checkbox" || step.as === "switch") return `Tick ${bold(target)}.`;
      if (step.as === "radio") return `Select ${bold(target)}.`;
      if (step.as === "tab") return `Open the ${bold(target)} tab.`;
      return `Click ${bold(target)}.`;
    case "set":
      if (!target) return null;
      if (step.as === "file") return `Upload ${value ? bold(value) : "the file"} in ${bold(target)}.`;
      if (step.secret || !value) return `Enter your ${bold(target)}.`;
      return `Enter ${bold(value)} in ${bold(target)}.`;
    case "choose":
      if (!target || !value) return null;
      return `Choose ${bold(value)} in ${bold(target)}.`;
    case "submit":
      return target ? `Click ${bold(target)} to submit.` : "Submit the form.";
    case "assert":
      if (target && value) return `${bold(target)} shows ${bold(value)}.`;
      if (target ?? value) return `You should see ${bold((target ?? value)!)}.`;
      return null;
    default:
      return null;
  }
}

/** Flatten a spec's action steps (branch arms included) by id. */
function stepsById(steps: CaseSpecStep[], into = new Map<string, CaseSpecStep>()) {
  for (const step of steps) {
    into.set(step.id, step);
    if (isBranchStep(step)) {
      stepsById(step.then, into);
      stepsById(step.else, into);
    }
  }
  return into;
}

/**
 * The guide for a run: the steps it carried out, in order, up to the first that failed. A step
 * that ran twice (a retry inside the run) appears once.
 */
export function guideFromRun(spec: { steps: CaseSpecStep[] }, runSteps: GuideRunStep[]): GuideStep[] {
  const byId = stepsById(spec.steps);
  const seen = new Set<string>();
  const guide: GuideStep[] = [];
  for (const runStep of [...runSteps].sort((a, b) => a.index - b.index)) {
    if (!runStep.ok) {
      break;
    }
    const step = runStep.stepId ? byId.get(runStep.stepId) : undefined;
    if (!step || seen.has(step.id)) {
      continue;
    }
    seen.add(step.id);
    const text = guideSentence(step);
    if (text) {
      guide.push({ number: guide.length + 1, text, screenshot: runStep.screenshot, runStepIndex: runStep.index });
    }
  }
  return guide;
}

/** Markdown for pasting into docs or tickets (screenshots are left out: they need hosting). */
export function guideMarkdown(input: { title: string; product: string | null; steps: GuideStep[] }) {
  const lines = [`# ${input.title}`, ""];
  if (input.product) {
    lines.push(`_${input.product}_`, "");
  }
  for (const step of input.steps) {
    lines.push(`${step.number}. ${step.text}`);
  }
  return `${lines.join("\n")}\n`;
}

/** HTML for a sentence: **bold** becomes <strong>, everything else is escaped. */
export function guideSentenceHtml(text: string) {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}
