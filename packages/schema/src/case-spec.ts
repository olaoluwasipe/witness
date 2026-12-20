import { z } from "zod";
import { targetKindSchema, splitTargetKind } from "./target-kind";

export {
  TARGET_KIND_DEFS,
  TARGET_KIND_GROUPS,
  TARGET_KINDS,
  parseTargetKind,
  splitTargetKind,
  targetKindDef,
  looksLikeCssSelector,
  targetKindSchema,
  type TargetKind,
  type TargetKindDef,
  type TargetKindGroup,
} from "./target-kind";

export const caseFixtureSchema = z.object({
  kind: z.string(),
  label: z.string(),
});

export const caseExpectSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("visible_text"),
    texts: z.array(z.string()).min(1),
  }),
  z.object({
    kind: z.literal("field_or_text"),
    target: z.string(),
    value: z.string(),
  }),
  z.object({
    kind: z.literal("url"),
    value: z.string().min(1),
    match: z.enum(["contains", "equals"]).optional(),
  }),
  z.object({
    kind: z.literal("http_status"),
    status: z.number().int(),
    url: z.string().min(1),
    method: z.string().optional(),
  }),
  z.object({
    kind: z.literal("element_count"),
    target: z.string().min(1),
    count: z.number().int().nonnegative(),
    as: targetKindSchema.optional(),
  }),
  z.object({
    kind: z.literal("no_js_errors"),
  }),
]);

export const stepGuardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("visible_text"),
    texts: z.array(z.string()).min(1),
  }),
  z.object({
    kind: z.literal("field_or_text"),
    target: z.string(),
    value: z.string(),
  }),
  z.object({
    kind: z.literal("url"),
    value: z.string().min(1),
    match: z.enum(["contains", "equals"]).optional(),
  }),
  z.object({
    kind: z.literal("http_status"),
    status: z.number().int(),
    url: z.string().min(1),
    method: z.string().optional(),
  }),
  z.object({
    kind: z.literal("element_count"),
    target: z.string().min(1),
    count: z.number().int().nonnegative(),
    as: targetKindSchema.optional(),
  }),
]);

export type StepGuard = z.infer<typeof stepGuardSchema>;

export const caseSpecActionStepSchema = z.object({
  id: z.string(),
  intent: z.enum(["navigate", "choose", "set", "submit", "click", "hover", "assert", "wait"]),
  route: z.string().optional(),
  target: z.string().optional(),
  value: z.string().optional(),
  as: targetKindSchema.optional(),
  secret: z.boolean().optional(),
  if: stepGuardSchema.optional(),
  unless: stepGuardSchema.optional(),
});

export type CaseSpecActionStep = z.infer<typeof caseSpecActionStepSchema>;

export type CaseSpecBranchStep = {
  id: string;
  intent: "branch";
  check: StepGuard;
  then: CaseSpecStep[];
  else: CaseSpecStep[];
};

export type CaseSpecStep = CaseSpecActionStep | CaseSpecBranchStep;

export const caseSpecStepSchema: z.ZodType<CaseSpecStep> = z.lazy(() =>
  z.union([
    caseSpecActionStepSchema,
    z.object({
      id: z.string(),
      intent: z.literal("branch"),
      check: stepGuardSchema,
      then: z.array(caseSpecStepSchema),
      else: z.array(caseSpecStepSchema),
    }),
  ]),
) as z.ZodType<CaseSpecStep>;

export function isBranchStep(step: { intent: string }): step is CaseSpecBranchStep {
  return step.intent === "branch";
}

export const caseSpecSchema = z.object({
  version: z.literal("1"),
  title: z.string(),
  setup: z
    .object({
      persona: z.string().optional(),
      fixtures: z.array(caseFixtureSchema).default([]),
      useSavedLogin: z.boolean().optional(),
      severity: z.enum(["blocker", "high", "medium"]).optional(),
      category: z.string().optional(),
      folder: z.string().optional(),
      viewport: z.string().optional(),
    })
    .optional(),
  steps: z.array(caseSpecStepSchema),
  expects: z.array(caseExpectSchema).default([]),
});

export type CaseSpec = z.infer<typeof caseSpecSchema>;

export const CASE_SEVERITIES = ["blocker", "high", "medium"] as const;

export type CaseSeverity = (typeof CASE_SEVERITIES)[number];

export const CASE_CATEGORIES = ["escalation", "scope", "tenant", "ui-parity", "audit"] as const;

export function activeGuard(guard?: StepGuard): StepGuard | undefined {
  if (!guard) {
    return undefined;
  }
  if (guard.kind === "visible_text" && !guard.texts.some((text) => text.trim())) {
    return undefined;
  }
  if (guard.kind === "field_or_text" && (!guard.target.trim() || !guard.value.trim())) {
    return undefined;
  }
  if (guard.kind === "url" && !guard.value.trim()) {
    return undefined;
  }
  if (guard.kind === "http_status" && (!guard.url.trim() || !Number.isFinite(guard.status))) {
    return undefined;
  }
  if (guard.kind === "element_count" && !guard.target.trim()) {
    return undefined;
  }
  return guard;
}

export function collapseSpace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

const ACTION_VERB =
  /(?:^|\s)((?:go to|navigate|open|goto|choose|select|pick|set|fill|type|enter|submit|save|click|press|wait|assert))\b/i;

function splitAtAction(text: string): { before: string; body: string } | null {
  const match = ACTION_VERB.exec(text);
  if (!match || match.index === undefined || match.index === 0) {
    return null;
  }
  return {
    before: text.slice(0, match.index).trim(),
    body: text.slice(match.index).trim(),
  };
}

function splitConditionAndAction(rest: string): { guard: string; body: string } | null {
  const marked = rest.match(/^(.+?)\s*(?:,|:|then)\s+(.+)$/i);
  if (marked?.[1] && marked[2]) {
    return { guard: marked[1].trim(), body: marked[2].trim() };
  }
  const atAction = splitAtAction(rest);
  if (atAction?.before) {
    return { guard: atAction.before, body: atAction.body };
  }
  return null;
}

export function isOpenConditional(line: string): boolean {
  const cleaned = collapseSpace(line).replace(/^\d+[.)]\s+/, "").replace(/^[-*]\s+/, "");
  if (!/^(if|unless|otherwise|else|or else)\b/i.test(cleaned)) {
    return false;
  }
  // "Otherwise click X" already has its action. Checked here because splitGuardPrefix needs the
  // previous If to parse it, and this question ("does the action come on the next line?") doesn't.
  const otherwise = cleaned.match(/^(?:otherwise|else|or else)\s*,?\s*(.*)$/i);
  if (otherwise) {
    return !otherwise[1]?.trim();
  }
  const split = splitGuardPrefix(cleaned);
  return /^(if|unless|otherwise|else|or else)\b/i.test(split.body);
}

export function parseGuardPhrase(phrase: string): StepGuard {
  return parseCheckPhrase(phrase);
}

export function parseCheckPhrase(phrase: string): StepGuard {
  const cleaned = collapseSpace(phrase)
    .replace(/\s+is\s+(visible|shown|present)$/i, "")
    .replace(/(?<!already)\s+exists$/i, "")
    .replace(/^(?:text|the text)\s+/i, "")
    .trim();
  if (!cleaned) {
    throw new Error("A guard needs some text to look for");
  }
  const status = cleaned.match(/^status\s+(\d{3})\s+(?:(get|post|put|patch|delete|head)\s+)?(.+)$/i);
  if (status?.[1] && status[3]) {
    return {
      kind: "http_status",
      status: Number(status[1]),
      url: status[3].trim(),
      ...(status[2] ? { method: status[2].toUpperCase() } : {}),
    };
  }
  const urlEquals = cleaned.match(/^url\s+equals\s+(.+)$/i);
  if (urlEquals?.[1]) {
    return { kind: "url", value: urlEquals[1].trim(), match: "equals" };
  }
  const url = cleaned.match(/^url\s+(.+)$/i);
  if (url?.[1]) {
    return { kind: "url", value: url[1].trim(), match: "contains" };
  }
  const count = cleaned.match(/^count\s+(\d+)\s+(.+)$/i);
  if (count?.[1] && count[2]) {
    const { rest, as } = splitTargetKind(` ${count[2].trim()}`);
    return {
      kind: "element_count",
      target: (rest || count[2]).trim(),
      count: Number(count[1]),
      ...(as ? { as } : {}),
    };
  }
  const field = cleaned.match(/^(.+?)\s+is\s+(.+)$/i);
  if (field?.[1] && field[2] && field[1].split(/\s+/).length <= 4) {
    return { kind: "field_or_text", target: field[1].trim(), value: field[2].trim() };
  }
  return { kind: "visible_text", texts: [cleaned] };
}

export function guardLabel(guard: StepGuard): string {
  if (guard.kind === "visible_text") {
    return guard.texts.join(", ");
  }
  if (guard.kind === "field_or_text") {
    return `${guard.target} is ${guard.value}`;
  }
  if (guard.kind === "url") {
    return `url ${guard.match === "equals" ? "equals " : ""}${guard.value}`;
  }
  if (guard.kind === "http_status") {
    return `status ${guard.status}${guard.method ? ` ${guard.method}` : ""} ${guard.url}`;
  }
  return `count ${guard.count} ${guard.target}${guard.as ? ` as ${guard.as}` : ""}`;
}

export function splitGuardPrefix(
  raw: string,
  previousIf?: StepGuard,
): {
  body: string;
  if?: StepGuard;
  unless?: StepGuard;
  lastIf?: StepGuard;
} {
  const cleaned = collapseSpace(raw).replace(/^\d+[.)]\s+/, "").replace(/^[-*]\s+/, "");

  const otherwise = cleaned.match(/^(?:otherwise|else|or else)\s*,?\s*(.*)$/i);
  if (otherwise && /^(?:otherwise|else|or else)\b/i.test(cleaned)) {
    const rest = otherwise[1]?.trim() ?? "";
    if (!rest) {
      return { body: cleaned, lastIf: previousIf };
    }
    if (!previousIf) {
      throw new Error(`"${raw}" uses Otherwise but no previous If step`);
    }
    return { body: rest, unless: previousIf, lastIf: previousIf };
  }

  if (/^if\s+/i.test(cleaned)) {
    const rest = cleaned.replace(/^if\s+/i, "").trim();
    const split = splitConditionAndAction(rest);
    if (split) {
      const guard = parseGuardPhrase(split.guard);
      return { body: split.body, if: guard, lastIf: guard };
    }
    return { body: cleaned, lastIf: previousIf };
  }

  if (/^unless\s+/i.test(cleaned)) {
    const rest = cleaned.replace(/^unless\s+/i, "").trim();
    const split = splitConditionAndAction(rest);
    if (split) {
      return {
        body: split.body,
        unless: parseGuardPhrase(split.guard),
        lastIf: previousIf,
      };
    }
    return { body: cleaned, lastIf: previousIf };
  }

  const suffixUnless = cleaned.match(/^(.+?)\s+unless\s+(.+)$/i);
  if (suffixUnless?.[1] && suffixUnless[2] && !/^(if|unless)\b/i.test(suffixUnless[1])) {
    return {
      body: suffixUnless[1],
      unless: parseGuardPhrase(suffixUnless[2]),
      lastIf: previousIf,
    };
  }

  const suffixIf = cleaned.match(/^(.+?)\s+if\s+(.+)$/i);
  if (suffixIf?.[1] && suffixIf[2] && !/^(if|unless)\b/i.test(suffixIf[1])) {
    const guard = parseGuardPhrase(suffixIf[2]);
    return { body: suffixIf[1], if: guard, lastIf: guard };
  }

  return { body: cleaned, lastIf: previousIf };
}
