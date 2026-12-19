import { prisma } from "@witnessai/db";
import { z } from "zod";

/** Every 5 minutes at the most, once a week at the least. */
export const SCHEDULE_MIN_MINUTES = 5;
export const SCHEDULE_MAX_MINUTES = 7 * 24 * 60;

const httpUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), "Use an http(s) URL");

export const scheduleFieldsSchema = z.object({
  name: z.string().trim().min(1, "Name the schedule").max(100),
  intervalMinutes: z.number().int().min(SCHEDULE_MIN_MINUTES).max(SCHEDULE_MAX_MINUTES),
  folder: z.string().trim().max(200).nullable().optional(),
  baseUrl: httpUrl.nullable().optional().or(z.literal("")),
  retries: z.number().int().min(0).max(2).optional(),
  enabled: z.boolean().optional(),
});

export const schedulePatchSchema = scheduleFieldsSchema.partial().extend({
  /** Start a check within the worker's next tick (about 15 seconds). */
  runNow: z.boolean().optional(),
});

export function scheduleData(body: z.infer<typeof schedulePatchSchema>) {
  return {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.intervalMinutes !== undefined ? { intervalMinutes: body.intervalMinutes } : {}),
    ...(body.folder !== undefined ? { folder: body.folder || null } : {}),
    ...(body.baseUrl !== undefined ? { baseUrlOverride: body.baseUrl || null } : {}),
    ...(body.retries !== undefined ? { retries: body.retries } : {}),
    ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
  };
}

const LAST_RESULTS = 10;

/** Schedules with their recent results (newest first) for the panel. */
export async function listSchedules(targetId: string) {
  const schedules = await prisma.schedule.findMany({
    where: { targetId },
    orderBy: { createdAt: "asc" },
    include: {
      suiteRuns: {
        orderBy: { createdAt: "desc" },
        take: LAST_RESULTS,
        select: { id: true, status: true, createdAt: true, finishedAt: true },
      },
    },
  });
  return schedules.map(({ suiteRuns, baseUrlOverride, ...schedule }) => ({
    ...schedule,
    baseUrl: baseUrlOverride,
    results: suiteRuns,
  }));
}
