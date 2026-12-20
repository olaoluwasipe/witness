import { z } from "zod";
import type { CasePromptActionStep } from "./case-prompt";
import type { TargetKind } from "./target-kind";

/**
 * Recording a case by clicking: the workbench streams a worker-held browser, sends clicks and
 * keys to it, and the worker turns each action into a case step. State lives in Redis only.
 */
export const RECORD_QUEUE = "witness-record";
/** A recording ends after this long without a command, and in any case after RECORD_MAX_MS. */
export const RECORD_IDLE_MS = 10 * 60_000;
export const RECORD_MAX_MS = 30 * 60_000;

export type RecordJobData = { sessionId: string };

export function recordSessionKey(id: string) {
  return `witness:record:${id}`;
}
export function recordCommandsKey(id: string) {
  return `witness:record:${id}:commands`;
}
export function recordEventsKey(id: string) {
  return `witness:record:${id}:events`;
}
/** The screencast id for a recording, so frames reuse the run stream plumbing. */
export function recordScreencastId(id: string) {
  return `rec_${id}`;
}

export const RECORD_KEYS = ["Enter", "Tab", "Backspace", "Escape", "ArrowDown", "ArrowUp"] as const;

export const recordCommandSchema = z.discriminatedUnion("type", [
  /** x and y are fractions (0–1) of the page as streamed, so the frame's display size doesn't matter. */
  z.object({ type: z.literal("click"), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  /** Record "this text is shown" at a point instead of clicking it. */
  z.object({ type: z.literal("check"), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  /** Rest the pointer on the element at a point (menus that open on hover) and record it. */
  z.object({ type: z.literal("hover"), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  z.object({ type: z.literal("type"), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("press"), key: z.enum(RECORD_KEYS) }),
  /** Pick an option of the select the last click opened. */
  z.object({ type: z.literal("choose"), value: z.string().max(500) }),
  /** Give the file picker the last click opened one of the product's test files (by name). */
  z.object({ type: z.literal("upload"), name: z.string().trim().min(1).max(255) }),
  z.object({ type: z.literal("goto"), route: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal("scroll"), dy: z.number().min(-5000).max(5000) }),
  z.object({ type: z.literal("stop") }),
]);
export type RecordCommand = z.infer<typeof recordCommandSchema>;

/** What the worker reads off the element at a point (or the focused one). */
export type RecordedElement = {
  tag: string;
  role: string | null;
  inputType: string | null;
  /** The name a person would use: label, aria-label, text, placeholder… */
  name: string | null;
  testId: string | null;
  /** For a select: its options' labels. */
  options?: string[];
  /** aria-haspopup, for buttons that open a list of options. */
  popup?: string | null;
  /** Current value of a field (after typing). */
  value?: string | null;
  /** Visible text at the point, for checks. */
  text?: string | null;
};

export type RecordEvent =
  | { kind: "step"; step: CasePromptActionStep; note?: string }
  /** Replace the last step (typing more into the same field). */
  | { kind: "replace"; step: CasePromptActionStep }
  | { kind: "options"; target: string; options: string[] }
  /** A click opened a file picker: choose one of the product's test files for it. */
  | { kind: "files"; target: string; files: string[] }
  | { kind: "error"; message: string }
  | { kind: "status"; status: "starting" | "replaying" | "ready" | "ended"; url?: string; message?: string }
  /**
   * Re-recording: the saved steps before `untilStepId` were replayed (null: all of them). When a
   * kept step fails on replay, `untilStepId` is that step, so recording carries on from there.
   */
  | { kind: "replayed"; untilStepId: string | null; count: number; message?: string };

const FIELD_TYPES = new Set(["text", "email", "password", "search", "tel", "url", "number", "date", "time", "datetime-local", "month", "week", ""]);

/** The step kind (`as`) that best describes an element, when its name alone could match others. */
export function recordedKind(element: RecordedElement): TargetKind | undefined {
  const role = element.role ?? "";
  if (element.tag === "select" || role === "combobox" || role === "listbox") return "select";
  if (element.tag === "textarea") return "textarea";
  if (element.tag === "input") {
    const type = element.inputType ?? "";
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "file") return "file";
    if (["button", "submit", "reset", "image"].includes(type)) return "button";
    if (FIELD_TYPES.has(type)) return "textbox";
  }
  if (element.tag === "button" || role === "button") return "button";
  if (element.tag === "a" || role === "link") return "link";
  if (role === "checkbox" || role === "switch") return "checkbox";
  if (role === "tab") return "tab";
  // The button kind also matches menu items.
  if (role === "menuitem") return "button";
  return undefined;
}

/**
 * A dropdown drawn by the page (not a native <select>): clicking it opens a list in the page,
 * and the option clicked next becomes a `choose` step.
 */
export function opensOptionList(element: RecordedElement) {
  if (element.tag === "select") return false;
  return element.role === "combobox" || element.role === "listbox" || element.popup === "listbox";
}

/** Whether typing goes into this element: the worker records `set` steps for these. */
export function isTextField(element: RecordedElement) {
  const kind = recordedKind(element);
  // A dropdown you type into to filter (react-select and the like) takes typing too.
  const filterInput =
    element.tag === "input" && element.role === "combobox" && FIELD_TYPES.has(element.inputType ?? "");
  return (
    kind === "textbox" || kind === "textarea" || element.role === "textbox" || element.role === "searchbox" || filterInput
  );
}

/** What a click on an element records (null: nothing useful to name, so nothing recorded). */
export function clickStep(element: RecordedElement, target: string | null): CasePromptActionStep | null {
  if (!target) {
    return null;
  }
  const kind = recordedKind(element);
  // Clicking into a field only focuses it; typing records the step.
  if (isTextField(element) || kind === "select") {
    return null;
  }
  return { intent: "click", target, ...(kind && kind !== "textbox" ? { as: kind } : {}) };
}

/** A `set` step for typing into a field; password values are marked secret. */
export function setStep(element: RecordedElement, target: string, value: string): CasePromptActionStep {
  const secret = element.inputType === "password";
  return {
    intent: "set",
    target,
    value,
    ...(element.tag === "textarea" ? { as: "textarea" as const } : {}),
    ...(secret ? { secret: true } : {}),
  };
}

/**
 * Typing more into the field the last step set replaces that step rather than adding one, so
 * "a", "ab", "abc" become one `set … to abc`.
 */
/**
 * Whether `next` takes the place of the last recorded step: more typing into the same field, or a
 * pick from a filterable dropdown after typing into it to filter (choosing types what it needs).
 */
export function shouldReplaceLast(last: CasePromptActionStep | undefined, next: CasePromptActionStep) {
  if (!last || last.intent !== "set" || last.target !== next.target) return false;
  return next.intent === "set" || next.intent === "choose";
}

/** Apply events to the recorded steps (the workbench's view of the recording). */
export function applyRecordEvents(steps: CasePromptActionStep[], events: RecordEvent[]) {
  const next = [...steps];
  for (const event of events) {
    if (event.kind === "step") {
      next.push(event.step);
    } else if (event.kind === "replace") {
      // The worker only replaces typing into the same field (or a pick after filtering it); if that
      // step was deleted, add it back.
      if (shouldReplaceLast(next[next.length - 1], event.step)) {
        next[next.length - 1] = event.step;
      } else {
        next.push(event.step);
      }
    }
  }
  return next;
}

/** A short, readable line for a recorded step, as the case editor would say it. */
export function recordedStepLabel(step: CasePromptActionStep) {
  const as = step.as && step.as !== "any" ? ` (${step.as})` : "";
  switch (step.intent) {
    case "navigate":
      return `Open ${step.route ?? "/"}`;
    case "click":
      return `Click ${step.target}${as}`;
    case "hover":
      return `Hover over ${step.target}${as}`;
    case "set":
      if (step.as === "file") return `Upload ${step.value} to ${step.target}`;
      return `Set ${step.target} to ${step.secret ? "••••" : step.value}`;
    case "choose":
      return `Choose ${step.value} in ${step.target}`;
    case "submit":
      return step.target ? `Submit ${step.target}` : "Submit the form";
    case "assert":
      return `Check “${step.target}” is shown`;
    default:
      return `${step.intent} ${step.target ?? ""}`.trim();
  }
}
