import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@witnessai/db";
import {
  caseExternalId,
  casePromptSchema,
  finalAttempts,
  isCsvUpload,
  MAX_SUITE_RETRIES,
  parseCaseCsvRecords,
  passedOnRetry,
  rollupSuiteStatus,
  type CasePrompt,
} from "@witnessai/schema";
import { persistCaseFields } from "@/lib/case-secrets";
import { ParseUnavailableError, parseEnglishToPrompt } from "@/lib/parse-case";
import { z } from "zod";

export const suiteRunCaseItemSchema = z
  .object({
    id: z.string().min(1).optional(),
    externalId: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .transform((value) => caseExternalId(value))
      .optional(),
    prompt: casePromptSchema.optional(),
    sourceEnglish: z.string().optional(),
  })
  .refine((item) => Boolean(item.id || item.externalId), {
    message: "Each case needs id or externalId",
  });

export const suiteRunBodySchema = z.object({
  cases: z.array(suiteRunCaseItemSchema).min(1).max(100),
  baseUrl: z.string().url().optional(),
  /** Extra attempts for a case that fails or errors (default 1). Left out of the request hash when unset. */
  retries: z.coerce.number().int().min(0).max(MAX_SUITE_RETRIES).optional(),
});

export type SuiteRunBody = z.infer<typeof suiteRunBodySchema>;
export type SuiteRunCaseItem = z.infer<typeof suiteRunCaseItemSchema>;

export function hashSuiteRunRequest(body: SuiteRunBody) {
  return createHash("sha256").update(JSON.stringify(body)).digest("hex");
}

function optionalUrl(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  return z.string().url().parse(trimmed);
}

function csvToSuiteBody(csv: string, baseUrl?: string, retries?: string | number): SuiteRunBody {
  const records = parseCaseCsvRecords(csv);
  if (records.length > 100) {
    throw new Error("At most 100 cases per suite run");
  }
  return suiteRunBodySchema.parse({
    cases: records.map((record) => ({
      externalId: record.externalId,
      prompt: record.prompt,
    })),
    ...(baseUrl ? { baseUrl } : {}),
    ...(retries !== undefined ? { retries } : {}),
  });
}

/** `?retries=` or `X-Witness-Retries`, for CSV uploads that have no JSON body to carry it. */
function optionalRetries(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

async function readFormCsv(form: FormData) {
  const entry = form.get("csv") ?? form.get("file") ?? form.get("cases");
  if (typeof entry === "string" && entry.trim()) {
    return entry;
  }
  if (entry && typeof entry === "object" && "text" in entry && typeof entry.text === "function") {
    const text = await entry.text();
    if (text.trim()) {
      return text;
    }
  }
  throw new Error("Upload a CSV file (field csv, file, or cases)");
}

export async function readSuiteRunBody(request: Request): Promise<SuiteRunBody> {
  const contentType = request.headers.get("content-type") ?? "";
  const url = new URL(request.url);
  const queryBaseUrl = optionalUrl(url.searchParams.get("baseUrl"));
  const headerBaseUrl = optionalUrl(request.headers.get("x-witness-base-url"));
  const sniffedRetries =
    optionalRetries(url.searchParams.get("retries")) ?? optionalRetries(request.headers.get("x-witness-retries"));

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const formBaseUrl = optionalUrl(typeof form.get("baseUrl") === "string" ? String(form.get("baseUrl")) : undefined);
    const formRetries = optionalRetries(typeof form.get("retries") === "string" ? String(form.get("retries")) : undefined);
    return csvToSuiteBody(
      await readFormCsv(form),
      formBaseUrl ?? queryBaseUrl ?? headerBaseUrl,
      formRetries ?? sniffedRetries,
    );
  }

  const raw = await request.text();
  const sniffedBaseUrl = queryBaseUrl ?? headerBaseUrl;
  if (
    contentType.includes("text/csv") ||
    contentType.includes("tab-separated") ||
    isCsvUpload("", contentType, raw)
  ) {
    return csvToSuiteBody(raw, sniffedBaseUrl, sniffedRetries);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw) as unknown;
  } catch {
    if (isCsvUpload("", contentType, raw)) {
      return csvToSuiteBody(raw, sniffedBaseUrl, sniffedRetries);
    }
    throw new Error("Send JSON cases or a CSV of test cases");
  }

  if (json && typeof json === "object" && !Array.isArray(json)) {
    const record = json as { csv?: unknown; baseUrl?: unknown; cases?: unknown; retries?: unknown };
    const jsonRetries =
      typeof record.retries === "number" || typeof record.retries === "string" ? record.retries : sniffedRetries;
    const jsonBaseUrl = optionalUrl(typeof record.baseUrl === "string" ? record.baseUrl : undefined);
    if (typeof record.csv === "string") {
      return csvToSuiteBody(record.csv, jsonBaseUrl ?? sniffedBaseUrl, jsonRetries);
    }
    return suiteRunBodySchema.parse({
      cases: record.cases,
      baseUrl: jsonBaseUrl ?? sniffedBaseUrl,
      ...(jsonRetries !== undefined ? { retries: jsonRetries } : {}),
    });
  }

  throw new Error("Send JSON cases or a CSV of test cases");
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

  if (item.prompt && item.externalId) {
    const named = await prisma.case.findMany({
      where: {
        targetId: target.id,
        externalId: null,
        title: { equals: item.prompt.what.title, mode: "insensitive" },
      },
    });
    if (named.length === 1 && named[0]) {
      return { testCase: await applyCaseWrite(named[0], item), created: false };
    }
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
    select: { id: true, retryOfId: true, status: true, startedAt: true },
  });
  const status = rollupSuiteStatus(finalAttempts(runs).map((run) => run.status));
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
  retries: number;
  runs: Array<{
    id: string;
    status: string;
    attempt: number;
    retryOfId: string | null;
    problemNote: string | null;
    failingStepIndex: number | null;
    consoleErrors: unknown;
    networkFailures: unknown;
    case: { id: string; title: string; externalId: string | null } | null;
    steps: Array<{ index: number; error: string | null; ok: boolean }>;
  }>;
};

export function serializeSuiteRun(suiteRun: SuiteRunRecord, options: { createdByCaseId?: Map<string, boolean> } = {}) {
  // Each case's last attempt decides; earlier attempts stay listed under `attempts`.
  const finalRuns = finalAttempts(suiteRun.runs);
  const status = rollupSuiteStatus(finalRuns.map((run) => run.status));
  const webUrl = productUrl(suiteRun.targetId);
  const attemptsByCase = new Map<string, Array<{ runId: string; attempt: number; status: string }>>();
  for (const run of suiteRun.runs) {
    const key = run.case?.id ?? run.id;
    const list = attemptsByCase.get(key) ?? [];
    list.push({ runId: run.id, attempt: run.attempt, status: run.status });
    attemptsByCase.set(key, list);
  }
  const cases = finalRuns.map((run) => {
    const testCase = run.case;
    return {
      caseId: testCase?.id ?? null,
      externalId: testCase?.externalId ?? null,
      title: testCase?.title ?? "Untitled",
      runId: run.id,
      status: run.status,
      attempt: run.attempt,
      flaky: passedOnRetry(run),
      attempts: (attemptsByCase.get(testCase?.id ?? run.id) ?? []).sort((a, b) => a.attempt - b.attempt),
      created: options.createdByCaseId?.get(testCase?.id ?? "") ?? false,
    };
  });
  const flaky = cases
    .filter((item) => item.flaky)
    .map(({ caseId, externalId, title, runId, attempt }) => ({ caseId, externalId, title, runId, attempts: attempt }));
  const failures = finalRuns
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
    retries: suiteRun.retries,
    cases,
    failures,
    flaky,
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

/**
 * A workbench batch's progress: one item per case (its final attempt) in queue order, without
 * steps or errors, so the page can poll it cheaply and resume it after a refresh.
 */
export async function loadBatchProgress(suiteRunId: string) {
  const suiteRun = await prisma.suiteRun.findUnique({
    where: { id: suiteRunId },
    select: {
      id: true,
      status: true,
      source: true,
      createdAt: true,
      runs: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, caseId: true, status: true, retryOfId: true },
      },
    },
  });
  if (!suiteRun) {
    return null;
  }
  return {
    id: suiteRun.id,
    status: suiteRun.status,
    source: suiteRun.source,
    createdAt: suiteRun.createdAt,
    items: finalAttempts(suiteRun.runs).flatMap((run) =>
      run.caseId ? [{ caseId: run.caseId, runId: run.id, status: run.status }] : [],
    ),
  };
}
