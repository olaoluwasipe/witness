import { z } from "zod";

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
]);

export type StepGuard = z.infer<typeof stepGuardSchema>;

export const TARGET_KINDS = [
  "any",
  "textbox",
  "button",
  "link",
  "checkbox",
  "select",
  "text",
] as const;

export const targetKindSchema = z.enum(TARGET_KINDS);

export type TargetKind = z.infer<typeof targetKindSchema>;

const TARGET_KIND_ALIASES: Record<string, TargetKind> = {
  any: "any",
  textbox: "textbox",
  input: "textbox",
  field: "textbox",
  button: "button",
  link: "link",
  checkbox: "checkbox",
  select: "select",
  dropdown: "select",
  combobox: "select",
  text: "text",
};

export function parseTargetKind(value: string | undefined): TargetKind | undefined {
  if (!value) {
    return undefined;
  }
  return TARGET_KIND_ALIASES[value.trim().toLowerCase()];
}

export function splitTargetKind(rest: string): { rest: string; as?: TargetKind } {
  const match = rest.match(/\s+as\s+(\w+)\s*(?==|$)/i);
  const token = match?.[1];
  if (!match || match.index === undefined || !token) {
    return { rest };
  }
  const kind = parseTargetKind(token);
  if (!kind) {
    return { rest };
  }
  const before = rest.slice(0, match.index).trim();
  const after = rest.slice(match.index + match[0].length).trim();
  const next = [before, after].filter(Boolean).join(" ");
  return kind === "any" ? { rest: next } : { rest: next, as: kind };
}

export const caseSpecActionStepSchema = z.object({
  id: z.string(),
  intent: z.enum(["navigate", "choose", "set", "submit", "click", "assert", "wait"]),
  route: z.string().optional(),
  target: z.string().optional(),
  value: z.string().optional(),
  as: targetKindSchema.optional(),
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
    })
    .optional(),
  steps: z.array(caseSpecStepSchema),
  expects: z.array(caseExpectSchema).default([]),
});

export type CaseSpec = z.infer<typeof caseSpecSchema>;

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
  const split = splitGuardPrefix(cleaned);
  return /^(if|unless|otherwise|else|or else)\b/i.test(split.body);
}

export function parseGuardPhrase(phrase: string): StepGuard {
  const cleaned = collapseSpace(phrase)
    .replace(/\s+is\s+(visible|shown|present)$/i, "")
    .replace(/(?<!already)\s+exists$/i, "")
    .replace(/^(?:text|the text)\s+/i, "")
    .trim();
  if (!cleaned) {
    throw new Error("A guard needs some text to look for");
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
  return `${guard.target} is ${guard.value}`;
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
