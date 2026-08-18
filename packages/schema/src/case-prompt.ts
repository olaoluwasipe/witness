import { z } from "zod";
import {
  caseExpectSchema,
  caseFixtureSchema,
  caseSpecSchema,
  caseSpecStepSchema,
  guardLabel,
  activeGuard,
  type CaseSpec,
} from "./case-spec";

export const casePromptStepSchema = caseSpecStepSchema.omit({ id: true }).extend({
  id: z.string().optional(),
});

export const casePromptSchema = z.object({
  version: z.literal("1"),
  where: z.object({
    route: z.string().min(1, "Where needs a route or page"),
  }),
  when: z.object({
    persona: z.string().optional(),
    timing: z.string().optional(),
    fixtures: z.array(caseFixtureSchema).default([]),
  }),
  what: z.object({
    title: z.string().min(1, "What needs a title"),
    steps: z.array(casePromptStepSchema).min(1, "What needs at least one step"),
    expects: z.array(caseExpectSchema).default([]),
  }),
});

export type CasePrompt = z.infer<typeof casePromptSchema>;

export function compilePromptToSpec(prompt: CasePrompt): CaseSpec {
  const steps = prompt.what.steps.map((step, index) => {
    const compacted = {
      ...step,
      id: step.id ?? `s${index + 1}`,
      route: step.route ?? (step.intent === "navigate" ? prompt.where.route : undefined),
      if: activeGuard(step.if),
      unless: activeGuard(step.unless),
    };
    if (!compacted.if) {
      delete compacted.if;
    }
    if (!compacted.unless) {
      delete compacted.unless;
    }
    return compacted;
  });

  const hasNavigate = steps.some((step) => step.intent === "navigate");
  const withEntry = hasNavigate
    ? steps
    : [
        {
          id: "s0",
          intent: "navigate" as const,
          route: prompt.where.route,
        },
        ...steps,
      ];

  return caseSpecSchema.parse({
    version: "1",
    title: prompt.what.title,
    setup: {
      persona: prompt.when.persona,
      fixtures: prompt.when.fixtures,
    },
    steps: withEntry,
    expects: prompt.what.expects,
  });
}

export function specToPrompt(spec: CaseSpec): CasePrompt {
  const navigate = spec.steps.find((step) => step.intent === "navigate");
  return casePromptSchema.parse({
    version: "1",
    where: { route: navigate?.route ?? "/" },
    when: {
      persona: spec.setup?.persona,
      fixtures: spec.setup?.fixtures ?? [],
    },
    what: {
      title: spec.title,
      steps: spec.steps,
      expects: spec.expects,
    },
  });
}

export function promptToSourceEnglish(prompt: CasePrompt): string {
  const fixtures = prompt.when.fixtures
    .map((fixture) => `${fixture.kind} ${fixture.label}`)
    .join(", ");
  const when = [prompt.when.persona, prompt.when.timing, fixtures || null]
    .filter(Boolean)
    .join("; ");
  const steps = prompt.what.steps
    .map((step, index) => {
      const bits = [step.intent, step.route, step.target, step.value].filter(Boolean);
      const body = bits.join(" ");
      if (step.if) {
        return `  ${index + 1}. If ${guardLabel(step.if)}, ${body}`;
      }
      if (step.unless) {
        return `  ${index + 1}. Unless ${guardLabel(step.unless)}, ${body}`;
      }
      return `  ${index + 1}. ${body}`;
    })
    .join("\n");
  const expects = prompt.what.expects
    .map((expect) => {
      if (expect.kind === "visible_text") {
        return `  - Sees ${expect.texts.join(", ")}`;
      }
      if (expect.kind === "field_or_text") {
        return `  - ${expect.target} is ${expect.value}`;
      }
      return "  - No JS errors";
    })
    .join("\n");

  return [
    `Case: ${prompt.what.title}`,
    `Where: ${prompt.where.route}`,
    when ? `When: ${when}` : null,
    "What:",
    steps,
    expects ? `Expect:\n${expects}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function parseUploadedCase(raw: unknown): CasePrompt {
  const asPrompt = casePromptSchema.safeParse(raw);
  if (asPrompt.success) {
    return asPrompt.data;
  }
  const asSpec = caseSpecSchema.safeParse(raw);
  if (asSpec.success) {
    return specToPrompt(asSpec.data);
  }
  throw new Error("Upload must be a What/When/Where prompt or a CaseSpec JSON file");
}
