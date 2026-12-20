import { z } from "zod";
import { isBranchStep, type CaseSpecStep } from "./case-spec";
import { targetBoxSchema, type TargetBox } from "./trace";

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
  /** Step.box: where the target was on the screenshot, if known. */
  box?: unknown;
  /** Step.clipStartMs / clipEndMs: where the step is in the run's video. */
  clipStartMs?: number | null;
  clipEndMs?: number | null;
};

/** A stretch of the run's video, in milliseconds from its start. */
export type GuideClip = { startMs: number; endMs: number };

export type GuideStep = {
  number: number;
  /** The case step this came from, for saving an edited sentence. */
  stepId: string;
  text: string;
  /** The sentence is one a person wrote, not the generated one. */
  edited: boolean;
  screenshot: string | null;
  runStepIndex: number;
  /** The highlight, as percentages of the screenshot, or null. */
  highlight: GuideHighlight | null;
  /** The step's part of the run's video, with a little before and after, or null. */
  clip: GuideClip | null;
};

/**
 * A step's clip: from just before it starts until a moment after it ends, so the clip shows what
 * the step led to. At least a second long.
 */
export function guideClip(startMs: number | null | undefined, endMs: number | null | undefined): GuideClip | null {
  if (typeof startMs !== "number" || typeof endMs !== "number" || endMs < startMs) return null;
  const start = Math.max(0, startMs - 300);
  return { startMs: start, endMs: Math.max(endMs + 700, start + 1_000) };
}

export type GuideHighlight = { left: number; top: number; width: number; height: number };

/** A box as percentages of the screenshot, padded a little and kept on it; null when unusable. */
export function guideHighlight(box: unknown): GuideHighlight | null {
  const parsed = targetBoxSchema.safeParse(box);
  if (!parsed.success) return null;
  const b: TargetBox = parsed.data;
  const pad = 6;
  const left = Math.max(0, b.x - pad);
  const top = Math.max(0, b.y - pad);
  const right = Math.min(b.viewportWidth, b.x + b.width + pad);
  const bottom = Math.min(b.viewportHeight, b.y + b.height + pad);
  if (right <= left || bottom <= top) return null;
  const pct = (value: number, of: number) => Math.round((value / of) * 10_000) / 100;
  return {
    left: pct(left, b.viewportWidth),
    top: pct(top, b.viewportHeight),
    width: pct(right - left, b.viewportWidth),
    height: pct(bottom - top, b.viewportHeight),
  };
}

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
    case "hover":
      return target ? `Point to ${bold(target)}.` : null;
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
export function guideFromRun(
  spec: { steps: CaseSpecStep[] },
  runSteps: GuideRunStep[],
  /** Case.guideText: sentences people rewrote, by step id. */
  edits: unknown = null,
): GuideStep[] {
  const rewritten = guideTextSchema.safeParse(edits ?? {});
  const overrides = rewritten.success ? rewritten.data : {};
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
    const generated = guideSentence(step);
    if (generated) {
      const own = overrides[step.id];
      guide.push({
        number: guide.length + 1,
        stepId: step.id,
        text: own ?? generated,
        edited: own !== undefined,
        screenshot: runStep.screenshot,
        runStepIndex: runStep.index,
        // Opening a page has nothing to point at.
        highlight: step.intent === "navigate" ? null : guideHighlight(runStep.box),
        clip: guideClip(runStep.clipStartMs, runStep.clipEndMs),
      });
    }
  }
  return guide;
}

/** A guide sentence someone wrote: plain text with **bold**, one line. */
export const guideSentenceSchema = z
  .string()
  .trim()
  .min(1, "Write a sentence, or reset to the original")
  .max(500, "Keep it under 500 characters")
  .transform((value) => value.replace(/\s*\n\s*/g, " "));

/** Case.guideText: rewritten sentences by case step id. */
export const guideTextSchema = z.record(z.string().min(1).max(200), z.string());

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
