import { locatorSuggestionSchema } from "./locator-suggest";
import { z } from "zod";

export const traceActionTypeSchema = z.enum([
  "goto",
  "click",
  "hover",
  "fill",
  "select",
  "check",
  "if",
  "press",
  "wait",
  "assert",
  "screenshot",
  "setup",
]);

export const traceViewportSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const targetBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  viewportWidth: z.number().positive(),
  viewportHeight: z.number().positive(),
});
export type TargetBox = z.infer<typeof targetBoxSchema>;

export const traceActionSchema = z.object({
  index: z.number().int().nonnegative(),
  type: traceActionTypeSchema,
  caseStepId: z.string().nullable().optional(),
  timestamp: z.string().datetime(),
  durationMs: z.number().nonnegative(),
  url: z.string().nullable(),
  selector: z.string().nullable(),
  selectorCandidates: z.array(z.string()).default([]),
  value: z.string().nullable(),
  screenshot: z.string().nullable(),
  ok: z.boolean(),
  skipped: z.boolean().optional().default(false),
  error: z.string().nullable(),
  /** Near matches on the page when the target was not found. */
  suggestions: z.array(locatorSuggestionSchema).optional(),
  /**
   * Where the step's target was on the screenshot (CSS pixels, with the viewport size), when the
   * page was still at the same URL when the screenshot was taken.
   */
  box: targetBoxSchema.optional(),
});

export const traceConsoleEntrySchema = z.object({
  level: z.enum(["log", "info", "warning", "error", "debug"]),
  text: z.string(),
  timestamp: z.string().datetime(),
  url: z.string().nullable().optional(),
});

export const traceNetworkFailureSchema = z.object({
  url: z.string(),
  status: z.number().int().nullable(),
  method: z.string(),
  timestamp: z.string().datetime(),
});

export const traceSchema = z.object({
  version: z.literal("1"),
  runId: z.string(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime(),
  /** When the video began (the page opened): step timestamps minus this are times in the video. */
  videoStartedAt: z.string().datetime().optional(),
  viewport: traceViewportSchema,
  baseUrl: z.string(),
  actions: z.array(traceActionSchema),
  console: z.array(traceConsoleEntrySchema).default([]),
  networkFailures: z.array(traceNetworkFailureSchema).default([]),
  setup: z
    .object({
      assumed: z.array(z.string()).default([]),
      note: z.string().optional(),
    })
    .optional(),
});

export type Trace = z.infer<typeof traceSchema>;
export type TraceAction = z.infer<typeof traceActionSchema>;
export type TraceActionType = z.infer<typeof traceActionTypeSchema>;
