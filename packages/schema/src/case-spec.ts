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

export const caseSpecStepSchema = z.object({
  id: z.string(),
  intent: z.enum(["navigate", "choose", "set", "submit", "click", "assert", "wait"]),
  route: z.string().optional(),
  target: z.string().optional(),
  value: z.string().optional(),
  if: stepGuardSchema.optional(),
  unless: stepGuardSchema.optional(),
});

export const caseSpecSchema = z.object({
  version: z.literal("1"),
  title: z.string(),
  setup: z
    .object({
      persona: z.string().optional(),
      fixtures: z.array(caseFixtureSchema).default([]),
    })
    .optional(),
  steps: z.array(caseSpecStepSchema),
  expects: z.array(caseExpectSchema).default([]),
});

export type CaseSpec = z.infer<typeof caseSpecSchema>;
export type StepGuard = z.infer<typeof stepGuardSchema>;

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

export function parseGuardPhrase(phrase: string): StepGuard {
  const cleaned = phrase
    .replace(/\s+is\s+(visible|shown|present)$/i, "")
    .replace(/\s+exists$/i, "")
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
  const cleaned = raw.replace(/^\d+[.)]\s+/, "").replace(/^[-*]\s+/, "").trim();

  const otherwise = cleaned.match(/^(?:otherwise|else|or else)\s*,?\s+(.+)$/i);
  if (otherwise?.[1]) {
    if (!previousIf) {
      throw new Error(`"${raw}" uses Otherwise but no previous If step`);
    }
    return { body: otherwise[1], unless: previousIf, lastIf: previousIf };
  }

  const ifThen = cleaned.match(/^if\s+(.+?)\s*(?:,|then)\s+(.+)$/i);
  if (ifThen?.[1] && ifThen[2]) {
    const guard = parseGuardPhrase(ifThen[1]);
    return { body: ifThen[2], if: guard, lastIf: guard };
  }

  const unlessThen = cleaned.match(/^unless\s+(.+?)\s*(?:,|then)\s+(.+)$/i);
  if (unlessThen?.[1] && unlessThen[2]) {
    const guard = parseGuardPhrase(unlessThen[1]);
    return { body: unlessThen[2], unless: guard, lastIf: previousIf };
  }

  const suffixUnless = cleaned.match(/^(.+?)\s+unless\s+(.+)$/i);
  if (suffixUnless?.[1] && suffixUnless[2]) {
    return {
      body: suffixUnless[1],
      unless: parseGuardPhrase(suffixUnless[2]),
      lastIf: previousIf,
    };
  }

  const suffixIf = cleaned.match(/^(.+?)\s+if\s+(.+)$/i);
  if (suffixIf?.[1] && suffixIf[2]) {
    const guard = parseGuardPhrase(suffixIf[2]);
    return { body: suffixIf[1], if: guard, lastIf: guard };
  }

  return { body: cleaned, lastIf: previousIf };
}
