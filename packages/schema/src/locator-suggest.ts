import { z } from "zod";

/**
 * "Did you mean…" for a step whose target was not on the page: the visible controls and labels
 * the worker saw, ranked by how close their names are to the missing text.
 */

export const LOCATOR_SUGGESTION_KINDS = [
  "button",
  "link",
  "textbox",
  "select",
  "checkbox",
  "menuitem",
  "tab",
  "label",
  "text",
] as const;
export type LocatorSuggestionKind = (typeof LOCATOR_SUGGESTION_KINDS)[number];

export const locatorSuggestionSchema = z.object({
  target: z.string(),
  kind: z.enum(LOCATOR_SUGGESTION_KINDS),
  score: z.number(),
});
export type LocatorSuggestion = z.infer<typeof locatorSuggestionSchema>;

export type LocatorCandidate = { name: string; kind: LocatorSuggestionKind };

const FIELD_KINDS = new Set<LocatorSuggestionKind>(["textbox", "select", "checkbox", "label"]);
const CLICK_KINDS = new Set<LocatorSuggestionKind>(["button", "link", "menuitem", "tab", "checkbox", "text"]);
/** Below this a match is more noise than help. */
export const SUGGESTION_MIN_SCORE = 0.5;
const MAX_NAME = 60;

export function normalizeLocatorText(value: string) {
  return value
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function levenshtein(a: string, b: string) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

function tokenDice(a: string, b: string) {
  const left = new Set(a.split(" ").filter(Boolean));
  const right = new Set(b.split(" ").filter(Boolean));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) {
    if (right.has(token)) shared += 1;
  }
  return (2 * shared) / (left.size + right.size);
}

/** 0–1: how close a candidate's name is to the text the step looked for. */
export function locatorSimilarity(target: string, name: string) {
  const a = normalizeLocatorText(target);
  const b = normalizeLocatorText(name);
  if (!a || !b) return 0;
  const edit = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  let score = 0.6 * edit + 0.4 * tokenDice(a, b);
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.includes(short)) {
    score = Math.max(score, 0.7 + 0.25 * (short.length / long.length));
  }
  return Math.round(score * 1000) / 1000;
}

/**
 * Best few candidates for a missing target. `wanted` is what the step does: "fill" prefers
 * fields, "click" prefers buttons and links. Exact matches are left out (the step already
 * tried that text), as are long text blocks.
 */
export function rankLocatorSuggestions(
  target: string,
  candidates: LocatorCandidate[],
  options: { wanted?: "fill" | "click" | "any"; limit?: number } = {},
): LocatorSuggestion[] {
  const wanted = options.wanted ?? "any";
  const goal = normalizeLocatorText(target);
  const best = new Map<string, LocatorSuggestion>();
  for (const candidate of candidates) {
    const name = candidate.name.replace(/\s+/g, " ").trim();
    const key = normalizeLocatorText(name);
    if (!key || key === goal || name.length > MAX_NAME) continue;
    let score = locatorSimilarity(target, name);
    const fits =
      wanted === "any" ||
      (wanted === "fill" ? FIELD_KINDS.has(candidate.kind) : CLICK_KINDS.has(candidate.kind));
    if (!fits) score *= 0.8;
    if (candidate.kind === "text") score *= 0.95;
    score = Math.round(score * 1000) / 1000;
    if (score < SUGGESTION_MIN_SCORE) continue;
    const existing = best.get(key);
    if (!existing || score > existing.score) {
      best.set(key, { target: name, kind: candidate.kind, score });
    }
  }
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.target.localeCompare(b.target))
    .slice(0, options.limit ?? 3);
}
