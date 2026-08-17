import { z } from "zod";

export const caseFixtureSchema = z.object({
  kind: z.string(),
  label: z.string(),
});

export const caseSpecStepSchema = z.object({
  id: z.string(),
  intent: z.enum(["navigate", "choose", "set", "submit", "click", "assert", "wait"]),
  route: z.string().optional(),
  target: z.string().optional(),
  value: z.string().optional(),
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
