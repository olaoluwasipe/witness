import { z } from "zod";

export const tourStepSchema = z.object({
  selector: z.string(),
  title: z.string(),
  body: z.string(),
  route: z.string().nullable().optional(),
});

export const tourExportSchema = z.object({
  key: z.string(),
  steps: z.array(tourStepSchema),
});

export type TourExport = z.infer<typeof tourExportSchema>;
export type TourStep = z.infer<typeof tourStepSchema>;
