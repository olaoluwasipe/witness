import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@witnessai/db";
import {
  casePromptSchema,
  rollupSuiteStatus,
  type CasePrompt,
} from "@witnessai/schema";
import { persistCaseFields } from "@/lib/case-secrets";
import { ParseUnavailableError, parseEnglishToPrompt } from "@/lib/parse-case";
import { z } from "zod";

export const suiteRunCaseItemSchema = z
  .object({
    id: z.string().min(1).optional(),
    externalId: z.string().trim().min(1).max(200).optional(),
    prompt: casePromptSchema.optional(),
    sourceEnglish: z.string().optional(),
  })
  .refine((item) => Boolean(item.id || item.externalId), {
    message: "Each case needs id or externalId",
  });

export const suiteRunBodySchema = z.object({
  cases: z.array(suiteRunCaseItemSchema).min(1).max(100),
  baseUrl: z.string().url().optional(),
});

export type SuiteRunBody = z.infer<typeof suiteRunBodySchema>;
export type SuiteRunCaseItem = z.infer<typeof suiteRunCaseItemSchema>;

export function hashSuiteRunRequest(body: SuiteRunBody) {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

export function readIdempotencyKey(request: Request) {
  const raw = request.headers.get("idempotency-key")?.trim() ?? "";
  if (!raw) {
    return null;
  }
  if (raw.length > 256) {
    throw new Error("Idempotency-Key is too long");
  }
  return raw;
}

export function productUrl(targetId: string) {
  const origin = (process.env.WEB_URL ?? "http://localhost:3201").replace(/\/$/, "");
  return `${origin}/products/${targetId}`;
}

export function dedupeSuiteCases(items: SuiteRunCaseItem[]) {
  const seen = new Set<string>();
  const unique: SuiteRunCaseItem[] = [];
  for (const item of items) {
    const key = item.id ? `id:${item.id}` : `ext:${item.externalId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

export async function upsertSuiteCase(
  target: { id: string; workspaceId: string },
  item: SuiteRunCaseItem,
) {
  if (item.id) {
    const existing = await prisma.case.findFirst({
      where: { id: item.id, targetId: target.id },
    });
    if (!existing) {
      throw new Error("One or more cases are not on this product");
    }
    const updated = await applyCaseWrite(existing, item);
    return { testCase: updated, created: false };
  }

  const existing = await prisma.case.findFirst({
    where: { targetId: target.id, externalId: item.externalId },
  });
  if (existing) {
    const updated = await applyCaseWrite(existing, item);
    return { testCase: updated, created: false };
  }

  const prompt = await promptForCreate(item);
  const fields = persistCaseFields(prompt, { incomingSourceEnglish: item.sourceEnglish });
  try {
    const created = await prisma.case.create({
      data: {
        workspaceId: target.workspaceId,
        targetId: target.id,
        externalId: item.externalId,
        ...fields,
      },
    });
    return { testCase: created, created: true };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && item.externalId) {
      const raced = await prisma.case.findFirst({
        where: { targetId: target.id, externalId: item.externalId },
      });
      if (raced) {
        return { testCase: await applyCaseWrite(raced, item), created: false };
      }
    }
    throw error;
  }
}

async function promptForCreate(item: SuiteRunCaseItem): Promise<CasePrompt> {
  if (item.prompt) {
    return item.prompt;
  }
  const english = item.sourceEnglish?.trim();
  if (english) {
    return parseEnglishToPrompt(english);
  }
  throw new Error(`Unknown case "${item.externalId}"; send prompt or sourceEnglish`);
}

async function applyCaseWrite(
  existing: {
    id: string;
    externalId: string | null;
    sourceEnglish: string;
    specPromptVersion: string | null;
  },
  item: SuiteRunCaseItem,
) {
  const english = item.sourceEnglish?.trim();
  const nextExternalId = item.externalId && item.externalId !== existing.externalId ? item.externalId : undefined;

  if (!item.prompt && !english) {
    if (!nextExternalId) {
      return prisma.case.findUniqueOrThrow({ where: { id: existing.id } });
    }
    return prisma.case.update({
      where: { id: existing.id },
      data: { externalId: nextExternalId },
    });
  }

  if (!item.prompt && english === existing.sourceEnglish) {
    if (!nextExternalId) {
      return prisma.case.findUniqueOrThrow({ where: { id: existing.id } });
    }
    return prisma.case.update({
      where: { id: existing.id },
      data: { externalId: nextExternalId },
    });
  }

  const prompt = item.prompt ?? (await parseEnglishToPrompt(english ?? existing.sourceEnglish));
  const fields = persistCaseFields(prompt, {
    incomingSourceEnglish: item.sourceEnglish,
    existingSourceEnglish: existing.sourceEnglish,
    existingVersion: existing.specPromptVersion,
  });
  return prisma.case.update({
    where: { id: existing.id },
    data: {
      ...fields,
      ...(nextExternalId ? { externalId: nextExternalId } : {}),
    },
  });
}

export async function syncSuiteRunStatus(suiteRunId: string) {
  const runs = await prisma.run.findMany({
    where: { suiteRunId },
    select: { status: true, startedAt: true },
  });
  const status = rollupSuiteStatus(runs.map((run) => run.status));
  const startedAt = runs.map((run) => run.startedAt).find((value) => value) ?? undefined;
  const terminal = status === "passed" || status === "failed" || status === "cancelled";
  return prisma.suiteRun.update({
    where: { id: suiteRunId },
    data: {
      status,
      ...(startedAt ? { startedAt } : {}),
      finishedAt: terminal ? new Date() : null,
    },
  });
}

function jsonCount(value: unknown) {
  return Array.isArray(value) ? value.length : 0;
}

type SuiteRunRecord = {
  id: string;
  status: string;
  targetId: string;
  baseUrlOverride: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  runs: Array<{
    id: string;
    status: string;
    problemNote: string | null;
    failingStepIndex: number | null;
    consoleErrors: unknown;
    networkFailures: unknown;
    case: { id: string; title: string; externalId: string | null } | null;
    steps: Array<{ index: number; error: string | null; ok: boolean }>;
  }>;
};

export function serializeSuiteRun(suiteRun: SuiteRunRecord, options: { createdByCaseId?: Map<string, boolean> } = {}) {
  const statuses = suiteRun.runs.map((run) => run.status);
  const status = rollupSuiteStatus(statuses);
  const webUrl = productUrl(suiteRun.targetId);
  const cases = suiteRun.runs.map((run) => {
    const testCase = run.case;
    return {
      caseId: testCase?.id ?? null,
      externalId: testCase?.externalId ?? null,
      title: testCase?.title ?? "Untitled",
      runId: run.id,
      status: run.status,
      created: options.createdByCaseId?.get(testCase?.id ?? "") ?? false,
    };
  });
  const failures = suiteRun.runs
    .filter((run) => run.status === "failed" || run.status === "error")
    .map((run) => {
      const failing =
        run.failingStepIndex != null
          ? run.steps.find((step) => step.index === run.failingStepIndex)
          : run.steps.find((step) => !step.ok && step.error);
      return {
        caseId: run.case?.id ?? null,
        externalId: run.case?.externalId ?? null,
        title: run.case?.title ?? "Untitled",
        runId: run.id,
        status: run.status,
        problemNote: run.problemNote,
        failingStepIndex: run.failingStepIndex,
        failingStepError: failing?.error ?? null,
        consoleErrorCount: jsonCount(run.consoleErrors),
        networkFailureCount: jsonCount(run.networkFailures),
        webUrl,
      };
    });

  return {
    id: suiteRun.id,
    status,
    targetId: suiteRun.targetId,
    baseUrl: suiteRun.baseUrlOverride,
    webUrl,
    cases,
    failures,
    createdAt: suiteRun.createdAt,
    startedAt: suiteRun.startedAt,
    finishedAt: suiteRun.finishedAt,
  };
}

export async function loadSuiteRun(id: string) {
  return prisma.suiteRun.findUnique({
    where: { id },
    include: {
      runs: {
        orderBy: { createdAt: "asc" },
        include: {
          case: { select: { id: true, title: true, externalId: true } },
          steps: { orderBy: { index: "asc" }, select: { index: true, error: true, ok: true } },
        },
      },
    },
  });
}

export function isParseUnavailable(error: unknown): error is ParseUnavailableError {
  return error instanceof ParseUnavailableError;
}
