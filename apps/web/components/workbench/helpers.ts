import { finalAttempts, isAnonymousPersona, passedOnRetry, type CasePrompt, type CasePromptStep } from "@witnessai/schema";
import { ensureStepIds } from "@/components/case-form";
import type { ProductCase, Step, ConsoleError, NetworkFailure, Run, Batch } from "./types";

export function pathFromUrl(url: string | null) {
  if (!url) {
    return "—";
  }
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || url;
  } catch {
    return url;
  }
}

export function shortId(id: string) {
  return id.slice(0, 8);
}

export function statusTone(status: string) {
  if (status === "passed" || status === "ok" || status === "ready" || status === "yes") {
    return "text-emerald-400";
  }
  if (status === "failed" || status === "error" || status === "fail") {
    return "text-red-400";
  }
  if (status === "running" || status === "queued") {
    return "text-amber-300";
  }
  if (status === "skipped" || status === "skip" || status === "no" || status === "cancelled") {
    return "text-zinc-500";
  }
  return "text-zinc-500";
}

export function severityTone(severity: string | undefined) {
  if (severity === "blocker") {
    return "text-red-400";
  }
  if (severity === "high") {
    return "text-orange-400";
  }
  if (severity === "medium") {
    return "text-amber-300";
  }
  return "text-zinc-500";
}

export const LIVE_RUN_STATUSES = ["queued", "running"];

export const TERMINAL_RUN_STATUSES = ["passed", "failed", "error", "cancelled"];

export function stepKind(step: Step) {
  switch (step.actionType) {
    case "goto":
      return "navigate";
    case "fill":
      return "set";
    case "select":
      return "choose";
    case "check":
    case "if":
      return "if";
    case "setup":
      return "setup";
    default:
      return step.actionType;
  }
}

export function stepMeta(step: Step) {
  if (step.error === "skipped") {
    return "skip";
  }
  if (step.error === "yes" || step.error === "no") {
    return step.error;
  }
  return step.ok ? "ok" : "fail";
}

export function stepLabel(step: Step) {
  if (stepKind(step) === "if") {
    return humanText(step.selector) ?? "page text";
  }
  if (step.actionType === "goto") {
    return humanText(step.selector) ?? pathFromUrl(step.url);
  }
  return humanText(step.selector) ?? humanText(step.intent) ?? step.actionType;
}

export function humanText(value: string | null | undefined) {
  if (!value?.trim()) {
    return null;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return null;
  }
  return value;
}

export function screenshotFor(run: Run | null, step: Step | null) {
  if (!run) {
    return undefined;
  }
  if (step?.screenshotArtifactId) {
    return run.artifacts.find((artifact) => artifact.id === step.screenshotArtifactId);
  }
  const shots = run.artifacts.filter((artifact) => artifact.kind === "screenshot");
  return shots.at(-1);
}

export function isCsvFile(file: File, text: string) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || file.type.includes("csv")) {
    return true;
  }
  const start = text.trimStart();
  const header = start.split(/\r?\n/, 1)[0] ?? "";
  return !start.startsWith("{") && !start.startsWith("[") && /\btitle\b/i.test(header);
}

export function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function isFlowFailure(step: Step) {
  if (step.ok) {
    return false;
  }
  return step.error !== "skipped" && step.error !== "yes" && step.error !== "no";
}

export function runErrorCounts(run: Run | null) {
  if (!run) {
    return { flow: 0, console: 0, network: 0, total: 0 };
  }
  const flow = run.steps.filter(isFlowFailure).length + (run.problemNote && !run.steps.some(isFlowFailure) ? 1 : 0);
  const consoleCount = asList<ConsoleError>(run.consoleErrors).length;
  const network = asList<NetworkFailure>(run.networkFailures).length;
  return { flow, console: consoleCount, network, total: flow + consoleCount + network };
}

export function caseFolderName(testCase: ProductCase) {
  return testCase.prompt.when.folder?.trim() ?? "";
}

export function casePersonaLabel(testCase: ProductCase) {
  const persona = testCase.prompt.when.persona;
  return isAnonymousPersona(persona) ? "anonymous visitor" : (persona?.trim() || "anonymous visitor");
}

export function uniqueFolderNames(cases: ProductCase[]) {
  const names = new Map<string, string>();
  for (const item of cases) {
    const folder = caseFolderName(item);
    if (!folder) {
      continue;
    }
    const key = folder.toLowerCase();
    if (!names.has(key)) {
      names.set(key, folder);
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export const CASE_MIME = "application/x-witness-case";

export const FOLDER_MIME = "application/x-witness-folder";

// Before folder order was saved on the product, each browser kept its own copy here.
export function legacyFolderOrderKey(productId: string) {
  return `witnessai.folderOrder.${productId}`;
}

export function readLegacyFolderOrder(productId: string): string[] {
  try {
    const raw = window.localStorage.getItem(legacyFolderOrderKey(productId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function orderFolderNames(names: string[], order: string[]) {
  const remaining = new Map(names.map((name) => [name.toLowerCase(), name]));
  const ordered: string[] = [];
  for (const item of order) {
    const name = remaining.get(item.toLowerCase());
    if (name) {
      ordered.push(name);
      remaining.delete(item.toLowerCase());
    }
  }
  return [...ordered, ...[...remaining.values()].sort((a, b) => a.localeCompare(b))];
}

export function moveFolderName(names: string[], from: string, to: string) {
  const fromIndex = names.findIndex((name) => name.toLowerCase() === from.toLowerCase());
  const toIndex = names.findIndex((name) => name.toLowerCase() === to.toLowerCase());
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) {
    return names;
  }
  const next = [...names];
  const [item] = next.splice(fromIndex, 1);
  if (!item) {
    return names;
  }
  next.splice(toIndex, 0, item);
  return next;
}

export function uniqueCategoryLabels(cases: ProductCase[]) {
  const names = new Map<string, string>();
  for (const item of cases) {
    const raw = item.prompt.when.category?.trim();
    if (!raw) {
      continue;
    }
    const key = raw.toLowerCase();
    if (!names.has(key)) {
      names.set(key, raw);
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export function uniquePersonaLabels(cases: ProductCase[], catalog: string[]) {
  const names = new Map<string, string>();
  function add(raw: string) {
    const label = isAnonymousPersona(raw) ? "anonymous visitor" : raw.trim();
    if (!label) {
      return;
    }
    const key = label.toLowerCase();
    if (!names.has(key)) {
      names.set(key, label);
    }
  }
  for (const item of cases) {
    add(item.prompt.when.persona ?? "");
  }
  for (const name of catalog) {
    add(name);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export function isUntested(testCase: ProductCase) {
  const latest = testCase.runs[0];
  return !latest || latest.status !== "passed";
}

export type CaseHealth = { passed: number; finished: number; flaky: boolean };

/**
 * Recent results for a case (the last few runs the explorer has): how many finished runs
 * passed, counting a retried run only by its retry, and whether any passed only on retry.
 */
export function caseHealth(testCase: ProductCase): CaseHealth {
  const finished = finalAttempts(testCase.runs).filter(
    (run) => run.status === "passed" || run.status === "failed" || run.status === "error",
  );
  return {
    passed: finished.filter((run) => run.status === "passed").length,
    finished: finished.length,
    flaky: testCase.runs.some(passedOnRetry),
  };
}

export function caseHealthText(health: CaseHealth) {
  if (health.finished === 0) {
    return "";
  }
  const rate = `${health.passed} of ${health.finished} recent runs passed`;
  return health.flaky ? `${rate}; passed only on retry at least once (flaky)` : rate;
}

export function latestRunStatus(testCase: ProductCase, run: Run | null, batch: Batch | null): string | null {
  if (batch) {
    for (let i = batch.items.length - 1; i >= 0; i -= 1) {
      const item = batch.items[i];
      if (item?.caseId === testCase.id) {
        return item.status;
      }
    }
  }
  if (run && testCase.runs.some((summary) => summary.id === run.id)) {
    return run.status;
  }
  return testCase.runs[0]?.status ?? null;
}

export function runStatusLabel(status: string | null): string {
  if (!status) {
    return "Never run";
  }
  if (status === "queued") {
    return "Queued";
  }
  if (status === "running") {
    return "Running";
  }
  return `Last run: ${status}`;
}

export function runStatusDotClass(status: string | null): string {
  if (!status) {
    return "border border-zinc-600 bg-transparent";
  }
  if (status === "passed") {
    return "bg-emerald-400";
  }
  if (status === "failed" || status === "error") {
    return "bg-red-400";
  }
  if (status === "running") {
    return "bg-sky-400 animate-pulse";
  }
  if (status === "queued") {
    return "bg-sky-400";
  }
  return "bg-zinc-500";
}

export function syncBatchItem(batch: Batch, runId: string, status: string): Batch {
  let changed = false;
  const items = batch.items.map((item) => {
    if (item.runId === runId && item.status !== status) {
      changed = true;
      return { ...item, status };
    }
    return item;
  });
  return changed ? { ...batch, items } : batch;
}

export function batchTally(batch: Batch) {
  let passed = 0;
  let failed = 0;
  let done = 0;
  for (const item of batch.items) {
    if (!TERMINAL_RUN_STATUSES.includes(item.status)) {
      continue;
    }
    done += 1;
    if (item.status === "passed") {
      passed += 1;
    } else if (item.status !== "cancelled") {
      failed += 1;
    }
  }
  return { done, total: batch.items.length, passed, failed };
}

export function copyPrompt(prompt: CasePrompt): CasePrompt {
  return ensureStepIds(JSON.parse(JSON.stringify(prompt)) as CasePrompt);
}

export function nextCopyTitle(title: string, existing: string[]): string {
  const used = new Set(existing.map((item) => item.toLowerCase()));
  const base = title.replace(/\s+\(copy(?: \d+)?\)$/i, "").trim() || title;
  let candidate = `${base} (copy)`;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base} (copy ${n})`;
    n += 1;
  }
  return candidate;
}

export function stripStepIds(steps: CasePromptStep[]): CasePromptStep[] {
  return steps.map((step) => {
    if (step.intent === "branch") {
      const { id: _id, ...rest } = step;
      return {
        ...rest,
        then: stripStepIds(step.then),
        else: stripStepIds(step.else),
      };
    }
    const { id: _id, ...rest } = step;
    return rest;
  });
}

export function duplicatePrompt(prompt: CasePrompt, title: string): CasePrompt {
  const cloned = JSON.parse(JSON.stringify(prompt)) as CasePrompt;
  return ensureStepIds({
    ...cloned,
    what: {
      ...cloned.what,
      title,
      steps: stripStepIds(cloned.what.steps),
    },
  });
}
