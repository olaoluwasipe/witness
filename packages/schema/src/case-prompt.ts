import { z } from "zod";
import {
  caseExpectSchema,
  caseFixtureSchema,
  caseSpecActionStepSchema,
  caseSpecSchema,
  guardLabel,
  activeGuard,
  stepGuardSchema,
  type CaseSpec,
  type CaseSpecStep,
  type StepGuard,
} from "./case-spec";

export type CasePromptActionStep = Omit<z.infer<typeof caseSpecActionStepSchema>, "id"> & {
  id?: string;
};

export type CasePromptBranchStep = {
  id?: string;
  intent: "branch";
  check: StepGuard;
  then: CasePromptStep[];
  else: CasePromptStep[];
};

export type CasePromptStep = CasePromptActionStep | CasePromptBranchStep;

const casePromptActionStepSchema = caseSpecActionStepSchema.omit({ id: true }).extend({
  id: z.string().optional(),
});

export const casePromptStepSchema: z.ZodType<CasePromptStep> = z.lazy(() =>
  z.union([
    casePromptActionStepSchema,
    z.object({
      id: z.string().optional(),
      intent: z.literal("branch"),
      check: stepGuardSchema,
      then: z.array(casePromptStepSchema),
      else: z.array(casePromptStepSchema),
    }),
  ]),
) as z.ZodType<CasePromptStep>;

export const casePromptSchema = z.object({
  version: z.literal("1"),
  where: z.object({
    route: z.string().min(1, "Where needs a route or page"),
  }),
  when: z.object({
    persona: z.string().optional(),
    timing: z.string().optional(),
    fixtures: z.array(caseFixtureSchema).default([]),
    useSavedLogin: z.boolean().optional(),
    severity: z.enum(["blocker", "high", "medium"]).optional(),
    category: z.string().optional(),
    folder: z.string().optional(),
    viewport: z.string().optional(),
  }),
  what: z.object({
    title: z.string().min(1, "What needs a title"),
    steps: z.array(casePromptStepSchema).min(1, "What needs at least one step"),
    expects: z.array(caseExpectSchema).default([]),
  }),
});

export type CasePrompt = z.infer<typeof casePromptSchema>;

export function compilePromptToSpec(prompt: CasePrompt): CaseSpec {
  const steps = prompt.what.steps.map((step, index) =>
    compactStep(step, index, prompt.where.route),
  );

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
      ...(prompt.when.useSavedLogin === undefined
        ? {}
        : { useSavedLogin: prompt.when.useSavedLogin }),
      ...(prompt.when.severity ? { severity: prompt.when.severity } : {}),
      ...(prompt.when.category ? { category: prompt.when.category } : {}),
      ...(prompt.when.folder?.trim() ? { folder: prompt.when.folder.trim() } : {}),
      ...(prompt.when.viewport?.trim() ? { viewport: prompt.when.viewport.trim() } : {}),
    },
    steps: withEntry,
    expects: prompt.what.expects,
  });
}

function compactStep(step: CasePromptStep, index: number, whereRoute: string): CaseSpecStep {
  if (step.intent === "branch") {
    return {
      id: step.id ?? `s${index + 1}`,
      intent: "branch",
      check: activeGuard(step.check) ?? step.check,
      then: step.then.map((child, childIndex) => compactStep(child, childIndex, whereRoute)),
      else: step.else.map((child, childIndex) => compactStep(child, childIndex, whereRoute)),
    };
  }

  const compacted = {
    id: step.id ?? `s${index + 1}`,
    intent: step.intent,
    route: step.route ?? (step.intent === "navigate" ? whereRoute : undefined),
    target: step.target,
    value: step.value,
    as: step.as && step.as !== "any" ? step.as : undefined,
    secret: step.secret ? true : undefined,
    if: activeGuard(step.if),
    unless: activeGuard(step.unless),
  };
  if (!compacted.if) {
    delete compacted.if;
  }
  if (!compacted.unless) {
    delete compacted.unless;
  }
  if (!compacted.route) {
    delete compacted.route;
  }
  if (!compacted.target) {
    delete compacted.target;
  }
  if (!compacted.value) {
    delete compacted.value;
  }
  if (!compacted.as) {
    delete compacted.as;
  }
  if (!compacted.secret) {
    delete compacted.secret;
  }
  return compacted;
}

export function specToPrompt(spec: CaseSpec): CasePrompt {
  return casePromptSchema.parse({
    version: "1",
    where: { route: findNavigateRoute(spec.steps) ?? "/" },
    when: {
      persona: spec.setup?.persona,
      fixtures: spec.setup?.fixtures ?? [],
      ...(spec.setup?.useSavedLogin === undefined
        ? {}
        : { useSavedLogin: spec.setup.useSavedLogin }),
      ...(spec.setup?.severity ? { severity: spec.setup.severity } : {}),
      ...(spec.setup?.category ? { category: spec.setup.category } : {}),
      ...(spec.setup?.folder ? { folder: spec.setup.folder } : {}),
      ...(spec.setup?.viewport ? { viewport: spec.setup.viewport } : {}),
    },
    what: {
      title: spec.title,
      steps: spec.steps,
      expects: spec.expects,
    },
  });
}

export function promptToSourceEnglish(prompt: CasePrompt): string {
  // One labeled line per field, so parseStructuredEnglish reads every When field back as it was.
  const when = [
    prompt.when.persona ? `Persona: ${prompt.when.persona}` : null,
    prompt.when.timing ? `Timing: ${prompt.when.timing}` : null,
    ...prompt.when.fixtures.map((fixture) => `Fixture: ${fixture.kind}: ${fixture.label}`),
    prompt.when.severity ? `Severity: ${prompt.when.severity}` : null,
    prompt.when.category ? `Category: ${prompt.when.category}` : null,
    prompt.when.folder ? `Folder: ${prompt.when.folder}` : null,
    prompt.when.viewport ? `Viewport: ${prompt.when.viewport}` : null,
    prompt.when.useSavedLogin === undefined ? null : `Saved login: ${prompt.when.useSavedLogin ? "on" : "off"}`,
  ]
    .filter(Boolean)
    .map((line) => `  ${line}`)
    .join("\n");
  const steps = formatEnglishSteps(prompt.what.steps, "  ");
  const expects = prompt.what.expects
    .map((expect) => {
      if (expect.kind === "visible_text") {
        return `  - Sees ${expect.texts.join(", ")}`;
      }
      if (expect.kind === "field_or_text") {
        return `  - ${expect.target} is ${expect.value}`;
      }
      if (expect.kind === "url") {
        return `  - url ${expect.match === "equals" ? "equals " : ""}${expect.value}`;
      }
      if (expect.kind === "http_status") {
        return `  - status ${expect.status}${expect.method ? ` ${expect.method}` : ""} ${expect.url}`;
      }
      if (expect.kind === "element_count") {
        return `  - count ${expect.count} ${expect.target}${expect.as ? ` as ${expect.as}` : ""}`;
      }
      return "  - No JS errors";
    })
    .join("\n");

  return [
    `Case: ${prompt.what.title}`,
    `Where: ${prompt.where.route}`,
    when ? `When:\n${when}` : null,
    "What:",
    steps,
    expects ? `Expect:\n${expects}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function formatEnglishSteps(steps: CasePromptStep[], indent: string): string {
  return steps
    .map((step, index) => {
      if (step.intent === "branch") {
        const nested = `${indent}   `;
        const yes = step.then.length > 0 ? formatEnglishSteps(step.then, `${nested}  `) : `${nested}  `;
        const no = step.else.length > 0 ? formatEnglishSteps(step.else, `${nested}  `) : `${nested}  `;
        return [
          `${indent}${index + 1}. If ${guardLabel(step.check)}`,
          `${nested}Yes:`,
          yes,
          `${nested}No:`,
          no,
        ].join("\n");
      }
      const bits = [
        step.intent,
        step.route,
        step.target,
        step.secret ? "••••" : step.value,
        step.as && step.as !== "any" ? `as ${step.as}` : null,
      ].filter(Boolean);
      const body = bits.join(" ");
      if (step.if) {
        return `${indent}${index + 1}. If ${guardLabel(step.if)}, ${body}`;
      }
      if (step.unless) {
        return `${indent}${index + 1}. Unless ${guardLabel(step.unless)}, ${body}`;
      }
      return `${indent}${index + 1}. ${body}`;
    })
    .join("\n");
}

function findNavigateRoute(steps: Array<{ intent: string; route?: string }>): string | undefined {
  for (const step of steps) {
    if (step.intent === "navigate" && step.route) {
      return step.route;
    }
  }
  return undefined;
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

/**
 * Point one step at a new target: the step a run reported as `stepId` (its compiled id, so
 * `s3` for the third step without an id) whose target is still `from`. Steps inside branches
 * count from 1 within their branch, so the old target disambiguates them. Null when no step
 * matches (the case changed since the run).
 */
export function retargetPromptStep(prompt: CasePrompt, stepId: string, from: string, to: string): CasePrompt | null {
  const wanted = from.trim();
  let done = false;
  const visit = (steps: CasePromptStep[]): CasePromptStep[] =>
    steps.map((step, index) => {
      if (done) {
        return step;
      }
      if (step.intent === "branch") {
        return { ...step, then: visit(step.then), else: visit(step.else) };
      }
      const id = step.id ?? `s${index + 1}`;
      if (id === stepId && (step.target ?? "").trim() === wanted) {
        done = true;
        return { ...step, target: to };
      }
      return step;
    });
  const steps = visit(prompt.what.steps);
  return done ? { ...prompt, what: { ...prompt.what, steps } } : null;
}
