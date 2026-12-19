"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import {
  CASE_SEVERITIES,
  DEVICE_PRESETS,
  VIEWPORT_KINDS,
  customViewportItem,
  isAnonymousPersona,
  parseViewportCatalog,
  viewportSlug,
  type CasePrompt,
  type CasePromptStep,
  type RedactedLoginCatalog,
  type ViewportCatalog,
  type ViewportItem,
  type ViewportKind,
} from "@witnessai/schema";
import { CaseForm, emptyPrompt, ensureStepIds } from "@/components/case-form";
import { FilesPanel } from "@/components/files-panel";
import { UserMenu } from "@/components/user-menu";
import { forgetProduct, rememberProduct } from "@/lib/recents";

type RunSummary = { id: string; status: string; createdAt: string };

type ProductCase = {
  id: string;
  title: string;
  status: string;
  prompt: CasePrompt;
  sourceEnglish: string;
  runs: RunSummary[];
};

type Product = {
  id: string;
  name: string;
  baseUrl: string;
  loginRecipe: RedactedLoginCatalog | null;
  viewport: ViewportCatalog;
  showCursor: boolean;
  folderOrder?: string[];
  cases: ProductCase[];
  role?: string;
  canRun?: boolean;
  canEdit?: boolean;
  canManage?: boolean;
};

type Step = {
  id: string;
  index: number;
  intent: string | null;
  actionType: string;
  selector: string | null;
  url: string | null;
  ok: boolean;
  error: string | null;
  screenshotArtifactId: string | null;
};

type Artifact = {
  id: string;
  kind: string;
  url: string;
};

type ConsoleError = {
  level?: string;
  text: string;
  timestamp?: string;
  url?: string | null;
};

type NetworkFailure = {
  url: string;
  status: number | null;
  method: string;
  timestamp?: string;
};

type Run = {
  id: string;
  caseId: string | null;
  status: string;
  problemNote: string | null;
  failingStepIndex: number | null;
  consoleErrors: ConsoleError[] | null;
  networkFailures: NetworkFailure[] | null;
  steps: Step[];
  artifacts: Artifact[];
};

type Selection =
  | { kind: "case"; caseId: string }
  | { kind: "run"; caseId: string; runId: string }
  | { kind: "step"; caseId: string; runId: string; stepId: string }
  | { kind: "new-case" };

type EditorTab = "case" | "browser" | "video";

function pathFromUrl(url: string | null) {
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

function shortId(id: string) {
  return id.slice(0, 8);
}

function statusTone(status: string) {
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

function severityTone(severity: string | undefined) {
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

const LIVE_RUN_STATUSES = ["queued", "running"];
const TERMINAL_RUN_STATUSES = ["passed", "failed", "error", "cancelled"];

function stepKind(step: Step) {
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

function stepMeta(step: Step) {
  if (step.error === "skipped") {
    return "skip";
  }
  if (step.error === "yes" || step.error === "no") {
    return step.error;
  }
  return step.ok ? "ok" : "fail";
}

function stepLabel(step: Step) {
  if (stepKind(step) === "if") {
    return humanText(step.selector) ?? "page text";
  }
  if (step.actionType === "goto") {
    return humanText(step.selector) ?? pathFromUrl(step.url);
  }
  return humanText(step.selector) ?? humanText(step.intent) ?? step.actionType;
}

function humanText(value: string | null | undefined) {
  if (!value?.trim()) {
    return null;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return null;
  }
  return value;
}

function screenshotFor(run: Run | null, step: Step | null) {
  if (!run) {
    return undefined;
  }
  if (step?.screenshotArtifactId) {
    return run.artifacts.find((artifact) => artifact.id === step.screenshotArtifactId);
  }
  const shots = run.artifacts.filter((artifact) => artifact.kind === "screenshot");
  return shots.at(-1);
}

function isCsvFile(file: File, text: string) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || file.type.includes("csv")) {
    return true;
  }
  const start = text.trimStart();
  const header = start.split(/\r?\n/, 1)[0] ?? "";
  return !start.startsWith("{") && !start.startsWith("[") && /\btitle\b/i.test(header);
}

function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function isFlowFailure(step: Step) {
  if (step.ok) {
    return false;
  }
  return step.error !== "skipped" && step.error !== "yes" && step.error !== "no";
}

function runErrorCounts(run: Run | null) {
  if (!run) {
    return { flow: 0, console: 0, network: 0, total: 0 };
  }
  const flow = run.steps.filter(isFlowFailure).length + (run.problemNote && !run.steps.some(isFlowFailure) ? 1 : 0);
  const consoleCount = asList<ConsoleError>(run.consoleErrors).length;
  const network = asList<NetworkFailure>(run.networkFailures).length;
  return { flow, console: consoleCount, network, total: flow + consoleCount + network };
}
function caseFolderName(testCase: ProductCase) {
  return testCase.prompt.when.folder?.trim() ?? "";
}

function casePersonaLabel(testCase: ProductCase) {
  const persona = testCase.prompt.when.persona;
  return isAnonymousPersona(persona) ? "anonymous visitor" : (persona?.trim() || "anonymous visitor");
}

function uniqueFolderNames(cases: ProductCase[]) {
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

const CASE_MIME = "application/x-witness-case";
const FOLDER_MIME = "application/x-witness-folder";

// Before folder order was saved on the product, each browser kept its own copy here.
function legacyFolderOrderKey(productId: string) {
  return `witnessai.folderOrder.${productId}`;
}

function readLegacyFolderOrder(productId: string): string[] {
  try {
    const raw = window.localStorage.getItem(legacyFolderOrderKey(productId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function orderFolderNames(names: string[], order: string[]) {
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

function moveFolderName(names: string[], from: string, to: string) {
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

function uniqueCategoryLabels(cases: ProductCase[]) {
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

function uniquePersonaLabels(cases: ProductCase[], catalog: string[]) {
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

function isUntested(testCase: ProductCase) {
  const latest = testCase.runs[0];
  return !latest || latest.status !== "passed";
}

function latestRunStatus(testCase: ProductCase, run: Run | null, batch: Batch | null): string | null {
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

function runStatusLabel(status: string | null): string {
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

function runStatusDotClass(status: string | null): string {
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

function RunStatusDot({ status }: { status: string | null }) {
  const label = runStatusLabel(status);
  return (
    <span
      role="img"
      title={label}
      aria-label={label}
      className={`mt-px size-2 shrink-0 rounded-full ${runStatusDotClass(status)}`}
    />
  );
}

type BatchItem = { caseId: string; runId: string; status: string };

type Batch = { items: BatchItem[]; stopped: boolean };

function syncBatchItem(batch: Batch, runId: string, status: string): Batch {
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

function batchTally(batch: Batch) {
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

function caseRowMeta(testCase: ProductCase) {
  const severity = testCase.prompt.when.severity;
  const category = testCase.prompt.when.category?.trim();
  if (!severity && !category) {
    return undefined;
  }
  return (
    <span className="flex max-w-[11rem] items-center gap-1">
      {severity ? <span className={severityTone(severity)}>{severity}</span> : null}
      {severity && category ? <span className="text-zinc-700">·</span> : null}
      {category ? <span className="truncate text-zinc-500">{category}</span> : null}
    </span>
  );
}

function copyPrompt(prompt: CasePrompt): CasePrompt {
  return ensureStepIds(JSON.parse(JSON.stringify(prompt)) as CasePrompt);
}

function nextCopyTitle(title: string, existing: string[]): string {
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

function stripStepIds(steps: CasePromptStep[]): CasePromptStep[] {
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

function duplicatePrompt(prompt: CasePrompt, title: string): CasePrompt {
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

async function postCases(productId: string, body: unknown) {
  const response = await fetch(`/api/targets/${productId}/cases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as {
    id?: string;
    ids?: string[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error ?? "Could not save cases");
  }
  if (data.ids?.length) {
    return data.ids;
  }
  return data.id ? [data.id] : [];
}

async function patchCase(caseId: string, prompt: CasePrompt, sourceEnglish?: string) {
  const response = await fetch(`/api/cases/${caseId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, sourceEnglish }),
  });
  const data = (await response.json()) as { id?: string; error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? "Could not update case");
  }
  if (!data.id) {
    throw new Error("Case was not updated");
  }
  return data.id;
}

export function Workbench({ productId, clerk }: { productId: string; clerk: boolean }) {
  const [product, setProduct] = useState<Product | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [tab, setTab] = useState<EditorTab>("case");
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<CasePrompt>(emptyPrompt("/"));
  const [sourceEnglish, setSourceEnglish] = useState("");
  const [caseQuery, setCaseQuery] = useState("");
  const [personaFilter, setPersonaFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [folderOrder, setFolderOrder] = useState<string[]>([]);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState<
    { kind: "case"; id: string } | { kind: "folder"; name: string } | null
  >(null);
  const draggingRef = useRef<typeof dragging>(null);
  const [expandedCaseIds, setExpandedCaseIds] = useState<Set<string>>(() => new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const [testFiles, setTestFiles] = useState<string[]>([]);
  const [batch, setBatch] = useState<Batch | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pollFailCount = useRef(0);

  const saveFolderOrder = useCallback(
    async (order: string[]) => {
      const response = await fetch(`/api/targets/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderOrder: order }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Could not save the folder order");
      }
    },
    [productId],
  );

  const loadProduct = useCallback(async () => {
    const response = await fetch(`/api/targets/${productId}`, { cache: "no-store" });
    if (response.status === 404) {
      throw new Error("Product not found");
    }
    if (!response.ok) {
      throw new Error("Could not load product");
    }
    const data = (await response.json()) as Product;
    setProduct(data);
    let order = data.folderOrder ?? [];
    // One-time move of an order this browser kept locally, if the product has none yet. The
    // local copy stays until the save lands, so a load that races the save still uses it.
    const legacy = readLegacyFolderOrder(productId);
    if (legacy.length > 0) {
      if (order.length === 0 && data.canEdit) {
        order = legacy;
        void saveFolderOrder(legacy)
          .then(() => window.localStorage.removeItem(legacyFolderOrderKey(productId)))
          .catch(() => undefined);
      } else {
        window.localStorage.removeItem(legacyFolderOrderKey(productId));
      }
    }
    setFolderOrder(order);
    return data;
  }, [productId, saveFolderOrder]);

  /**
   * Refresh run summaries for a few cases (run dots, run lists, batch progress) without
   * reloading every case's prompt. Falls back to nothing on error; the next refresh catches up.
   */
  const refreshCaseRuns = useCallback(
    async (caseIds: string[]) => {
      const ids = [...new Set(caseIds)].slice(0, 100);
      if (ids.length === 0) {
        return;
      }
      const response = await fetch(
        `/api/targets/${productId}/case-runs?ids=${ids.map(encodeURIComponent).join(",")}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as { cases?: Array<{ id: string; runs: RunSummary[] }> };
      const runsByCase = new Map((data.cases ?? []).map((item) => [item.id, item.runs]));
      setProduct((current) =>
        current
          ? {
              ...current,
              cases: current.cases.map((item) => {
                const runs = runsByCase.get(item.id);
                return runs ? { ...item, runs } : item;
              }),
            }
          : current,
      );
    },
    [productId],
  );

  const loadTestFiles = useCallback(async () => {
    const response = await fetch(`/api/targets/${productId}/files`, { cache: "no-store" });
    if (!response.ok) {
      return;
    }
    const data = (await response.json()) as { files?: { name: string }[] };
    setTestFiles((data.files ?? []).map((item) => item.name).filter(Boolean));
  }, [productId]);

  useEffect(() => {
    rememberProduct(productId);
    void loadProduct()
      .then((loaded) => {
        setSelection((current) => {
          if (current) {
            return current;
          }
          const first = loaded.cases[0];
          return first ? { kind: "case", caseId: first.id } : null;
        });
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Load failed");
      });
    void loadTestFiles();
  }, [loadProduct, loadTestFiles, productId]);

  useEffect(() => {
    setFolderOrder([]);
    setFiltersOpen(false);
    draggingRef.current = null;
    setDragging(null);
    setDropKey(null);
  }, [productId]);

  const selectedCase = useMemo(() => {
    if (!product || !selection || !("caseId" in selection)) {
      return null;
    }
    return product.cases.find((item) => item.id === selection.caseId) ?? null;
  }, [product, selection]);

  const visibleCases = useMemo(() => {
    if (!product) {
      return [];
    }
    const query = caseQuery.trim().toLowerCase();
    const persona = personaFilter.trim().toLowerCase();
    const severity = severityFilter.trim().toLowerCase();
    const category = categoryFilter.trim().toLowerCase();
    return product.cases.filter((item) => {
      if (persona && casePersonaLabel(item).toLowerCase() !== persona) {
        return false;
      }
      if (severity && (item.prompt.when.severity ?? "") !== severity) {
        return false;
      }
      if (category && (item.prompt.when.category ?? "").trim().toLowerCase() !== category) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        item.title.toLowerCase().includes(query) ||
        item.sourceEnglish.toLowerCase().includes(query) ||
        caseFolderName(item).toLowerCase().includes(query) ||
        (item.prompt.when.severity ?? "").includes(query) ||
        (item.prompt.when.category ?? "").toLowerCase().includes(query)
      );
    });
  }, [product, caseQuery, personaFilter, severityFilter, categoryFilter]);

  const folderGroups = useMemo(() => {
    const named = new Map<string, ProductCase[]>();
    const ungrouped: ProductCase[] = [];
    for (const item of visibleCases) {
      const folder = caseFolderName(item);
      if (!folder) {
        ungrouped.push(item);
        continue;
      }
      const key = folder.toLowerCase();
      const current = named.get(key);
      if (current) {
        current.push(item);
      } else {
        named.set(key, [item]);
      }
    }
    const folders = orderFolderNames(uniqueFolderNames(visibleCases), folderOrder).map((name) => ({
      name,
      cases: named.get(name.toLowerCase()) ?? [],
    }));
    return {
      hasFolders: folders.length > 0,
      folders,
      ungrouped,
    };
  }, [visibleCases, folderOrder]);

  const personaOptions = useMemo(
    () => uniquePersonaLabels(product?.cases ?? [], product?.loginRecipe?.personas.map((entry) => entry.name) ?? []),
    [product],
  );
  const categoryOptions = useMemo(() => uniqueCategoryLabels(product?.cases ?? []), [product]);

  const productFolders = useMemo(() => uniqueFolderNames(product?.cases ?? []), [product]);
  const untestedCases = useMemo(
    () => (product?.cases ?? []).filter(isUntested),
    [product],
  );

  function toggleFolderCollapsed(name: string) {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(name.toLowerCase())) {
        next.delete(name.toLowerCase());
      } else {
        next.add(name.toLowerCase());
      }
      return next;
    });
  }

  function toggleCaseExpanded(caseId: string) {
    setExpandedCaseIds((current) => {
      const next = new Set(current);
      if (next.has(caseId)) {
        next.delete(caseId);
      } else {
        next.add(caseId);
      }
      return next;
    });
  }

  useEffect(() => {
    if (selection?.kind === "new-case") {
      return;
    }
    if (selectedCase) {
      setDraft(copyPrompt(selectedCase.prompt));
      setSourceEnglish(selectedCase.sourceEnglish);
    }
  }, [selectedCase?.id, selection?.kind]);

  const poll = useCallback(async (id: string) => {
    const reconnecting = "Reconnecting to run…";
    function notePollFailure(message: string, fatal: boolean) {
      if (fatal) {
        pollFailCount.current = 3;
        setError(message);
        return;
      }
      pollFailCount.current += 1;
      setError(pollFailCount.current >= 3 ? message : reconnecting);
    }

    try {
      const response = await fetch(`/api/runs/${id}`, { cache: "no-store" });
      const data = (await response.json()) as Run & { error?: string };
      if (!response.ok) {
        const message = data.error ?? "Could not load run";
        const fatal = response.status === 401 || response.status === 403 || response.status === 404;
        notePollFailure(message, fatal);
        return null;
      }
      pollFailCount.current = 0;
      setError((current) =>
        current === reconnecting || current === "Could not load run" || current === "Poll failed" ? null : current,
      );
      setRun(data);
      return data;
    } catch {
      notePollFailure("Could not load run", false);
      return null;
    }
  }, []);

  const selectedRunId =
    selection?.kind === "run" || selection?.kind === "step" ? selection.runId : null;

  useEffect(() => {
    pollFailCount.current = 0;
  }, [selectedRunId]);

  useEffect(() => {
    if (!selectedRunId) {
      return;
    }
    void poll(selectedRunId);
  }, [selection, poll, selectedRunId]);

  const runId = run?.id;
  const runStatus = run?.status;

  useEffect(() => {
    if (!runId || !runStatus || TERMINAL_RUN_STATUSES.includes(runStatus)) {
      return;
    }
    const timer = window.setInterval(() => {
      void poll(runId);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runId, runStatus, poll]);

  const previousRunStatus = useRef<string | undefined>(undefined);
  const runCaseId = run?.caseId;
  useEffect(() => {
    const wasLive = Boolean(previousRunStatus.current && LIVE_RUN_STATUSES.includes(previousRunStatus.current));
    previousRunStatus.current = runStatus;
    if (wasLive && runStatus && TERMINAL_RUN_STATUSES.includes(runStatus) && runCaseId) {
      void refreshCaseRuns([runCaseId]).catch(() => undefined);
    }
  }, [runId, runStatus, runCaseId, refreshCaseRuns]);

  useEffect(() => {
    if (!run) {
      return;
    }
    setBatch((current) => (current ? syncBatchItem(current, run.id, run.status) : current));
  }, [run]);

  useEffect(() => {
    if (!product) {
      return;
    }
    setBatch((current) => {
      if (!current) {
        return current;
      }
      let next = current;
      for (const testCase of product.cases) {
        for (const summary of testCase.runs) {
          const updated = syncBatchItem(next, summary.id, summary.status);
          if (updated !== next) {
            next = updated;
          }
        }
      }
      return next;
    });
  }, [product]);

  useEffect(() => {
    if (!batch || batch.stopped || !runId || !runStatus || !TERMINAL_RUN_STATUSES.includes(runStatus)) {
      return;
    }
    const index = batch.items.findIndex((item) => item.runId === runId);
    const next = index >= 0 ? batch.items[index + 1] : undefined;
    if (!next) {
      return;
    }
    if ((selection?.kind === "run" || selection?.kind === "step") && selection.runId === next.runId) {
      return;
    }
    setExpandedCaseIds((current) => new Set(current).add(next.caseId));
    setSelection({ kind: "run", caseId: next.caseId, runId: next.runId });
    setTab("browser");
  }, [batch, runId, runStatus, selection]);

  const running = Boolean(runStatus && LIVE_RUN_STATUSES.includes(runStatus));
  const batchLive = Boolean(batch && batch.items.some((item) => LIVE_RUN_STATUSES.includes(item.status)));
  const tally = batch ? batchTally(batch) : null;
  const canEdit = product?.canEdit !== false;
  const canRun = product?.canRun !== false;
  const canManage = Boolean(product?.canManage);
  const errorCounts = runErrorCounts(run);
  const video = run?.artifacts.find((artifact) => artifact.kind === "video");
  const selectedStep =
    selection?.kind === "step"
      ? (run?.steps.find((step) => step.id === selection.stepId) ?? null)
      : null;
  const screenshot = screenshotFor(run, selectedStep);

  async function saveCase() {
    setBusy(true);
    setError(null);
    try {
      const existingId = selection && selection.kind !== "new-case" ? selection.caseId : null;
      const id = existingId
        ? await patchCase(existingId, draft, sourceEnglish)
        : (await postCases(productId, { prompt: draft, sourceEnglish }))[0];
      await loadProduct();
      if (id) {
        setSelection({ kind: "case", caseId: id });
        setTab("case");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not save case");
    } finally {
      setBusy(false);
    }
  }

  async function uploadCase(file: File) {
    setBusy(true);
    setError(null);
    try {
      const text = await file.text();
      const payload = isCsvFile(file, text) ? { csv: text } : (JSON.parse(text) as unknown);
      const created = await postCases(productId, payload);
      await loadProduct();
      if (created[0]) {
        setSelection({ kind: "case", caseId: created[0] });
        setTab("case");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Upload a CSV or JSON file");
    } finally {
      setBusy(false);
    }
  }

  async function importSampleCsv() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/fixtures/sample-cases");
      if (!response.ok) {
        throw new Error("Could not load the sample CSV");
      }
      const csv = await response.text();
      const created = await postCases(productId, { csv, skipExisting: true });
      await loadProduct();
      if (created[0]) {
        setSelection({ kind: "case", caseId: created[0] });
        setTab("case");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not parse sample CSV");
    } finally {
      setBusy(false);
    }
  }

  async function duplicateCase(testCase: ProductCase) {
    if (!product) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const prompt = duplicatePrompt(
        testCase.prompt,
        nextCopyTitle(
          testCase.title,
          product.cases.map((item) => item.title),
        ),
      );
      const created = await postCases(productId, { prompt });
      await loadProduct();
      if (created[0]) {
        setDraft(copyPrompt(prompt));
        setSourceEnglish("");
        setSelection({ kind: "case", caseId: created[0] });
        setTab("case");
        setRun(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not duplicate case");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCase(testCase: ProductCase) {
    const confirmed = window.confirm(
      `Delete “${testCase.title}” and its runs and videos? This cannot be undone.`,
    );
    if (!confirmed) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/cases/${testCase.id}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not delete case");
      }
      const loaded = await loadProduct();
      setRun(null);
      const next = loaded.cases[0];
      setSelection(next ? { kind: "case", caseId: next.id } : { kind: "new-case" });
      if (!next) {
        setDraft(emptyPrompt("/"));
        setSourceEnglish("");
      }
      setTab("case");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete case");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAllCases() {
    if (!product || product.cases.length === 0) {
      return;
    }
    const count = product.cases.length;
    const confirmed = window.confirm(
      `Delete all ${count} test case${count === 1 ? "" : "s"} on this product, plus their runs and videos? This cannot be undone.`,
    );
    if (!confirmed) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}/cases`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not delete test cases");
      }
      await loadProduct();
      setRun(null);
      setBatch(null);
      setSelection({ kind: "new-case" });
      setDraft(emptyPrompt("/"));
      setSourceEnglish("");
      setTab("case");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete test cases");
    } finally {
      setBusy(false);
    }
  }

  async function deleteProduct() {
    if (!product) {
      return;
    }
    const typed = window.prompt(
      `Delete the product “${product.name}” with ${product.cases.length === 1 ? "its 1 test case" : `all ${product.cases.length} test cases`}, their runs and videos, saved logins, and files? This cannot be undone.\n\nType the product name to confirm.`,
    );
    if (typed === null) {
      return;
    }
    if (typed.trim() !== product.name.trim()) {
      setError("The name did not match, so nothing was deleted.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not delete the product");
      }
      forgetProduct(product.id);
      window.location.assign("/");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete the product");
      setBusy(false);
    }
  }

  async function stopRun() {
    setError(null);
    const ids = batch
      ? batch.items.filter((item) => !TERMINAL_RUN_STATUSES.includes(item.status)).map((item) => item.runId)
      : run
        ? [run.id]
        : [];
    setBatch((current) => (current ? { ...current, stopped: true } : current));
    if (ids.length === 0) {
      return;
    }
    try {
      await Promise.all(
        ids.map(async (id) => {
          const response = await fetch(`/api/runs/${id}/cancel`, { method: "POST" });
          const data = (await response.json()) as { error?: string };
          if (!response.ok) {
            throw new Error(data.error ?? "Could not stop the run");
          }
        }),
      );
      setBatch((current) => {
        if (!current) {
          return current;
        }
        return {
          ...current,
          stopped: true,
          items: current.items.map((item) =>
            TERMINAL_RUN_STATUSES.includes(item.status) ? item : { ...item, status: "cancelled" },
          ),
        };
      });
      if (run && ids.includes(run.id)) {
        await poll(run.id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not stop the run");
    }
  }

  async function startBatch(cases: ProductCase[]) {
    if (cases.length === 0) {
      return;
    }
    if (cases.length > 100) {
      setError("Run at most 100 cases at a time");
      return;
    }
    if (cases.length > 8 && !window.confirm(`Run ${cases.length} cases? They queue and run one at a time.`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/targets/${productId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseIds: cases.map((item) => item.id) }),
      });
      const data = (await response.json()) as {
        runs?: Array<{ id: string; caseId: string; status: string }>;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not start runs");
      }
      const items = (data.runs ?? []).map((item) => ({
        caseId: item.caseId,
        runId: item.id,
        status: item.status,
      }));
      const first = items[0];
      if (!first) {
        throw new Error("Runs were not created");
      }
      setBatch({ items, stopped: false });
      await refreshCaseRuns(items.map((item) => item.caseId));
      setRun(null);
      setExpandedCaseIds((current) => new Set(current).add(first.caseId));
      setSelection({ kind: "run", caseId: first.caseId, runId: first.runId });
      setTab("browser");
      await poll(first.runId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start runs");
    } finally {
      setBusy(false);
    }
  }

  async function runCase(testCase: ProductCase) {
    setBusy(true);
    setError(null);
    setBatch(null);
    try {
      const response = await fetch(`/api/cases/${testCase.id}/runs`, { method: "POST" });
      const data = (await response.json()) as { id?: string; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not start run");
      }
      if (!data.id) {
        throw new Error("Run was not created");
      }
      await refreshCaseRuns([testCase.id]);
      setRun(null);
      setExpandedCaseIds((current) => new Set(current).add(testCase.id));
      setSelection({ kind: "run", caseId: testCase.id, runId: data.id });
      setTab("browser");
      await poll(data.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start run");
    } finally {
      setBusy(false);
    }
  }

  function persistFolderOrder(order: string[]) {
    const previous = folderOrder;
    setFolderOrder(order);
    saveFolderOrder(order).catch((err: unknown) => {
      setFolderOrder(previous);
      setError(err instanceof Error ? err.message : "Could not save the folder order");
    });
  }

  function reorderFolder(from: string, to: string) {
    persistFolderOrder(moveFolderName(
      folderGroups.folders.map((group) => group.name),
      from,
      to,
    ));
  }

  async function moveCaseToFolder(caseId: string, folder: string | null) {
    if (!product) {
      return;
    }
    const testCase = product.cases.find((item) => item.id === caseId);
    if (!testCase) {
      return;
    }
    const current = caseFolderName(testCase);
    const next = folder?.trim() ?? "";
    if (current.toLowerCase() === next.toLowerCase()) {
      return;
    }
    const prompt = copyPrompt(testCase.prompt);
    if (next) {
      prompt.when.folder = next;
    } else {
      delete prompt.when.folder;
    }
    setProduct((currentProduct) => {
      if (!currentProduct) {
        return currentProduct;
      }
      return {
        ...currentProduct,
        cases: currentProduct.cases.map((item) => (item.id === caseId ? { ...item, prompt } : item)),
      };
    });
    if (selection && "caseId" in selection && selection.caseId === caseId) {
      setDraft((currentDraft) => {
        const updated = copyPrompt(currentDraft);
        if (next) {
          updated.when.folder = next;
        } else {
          delete updated.when.folder;
        }
        return updated;
      });
    }
    try {
      await patchCase(caseId, prompt, testCase.sourceEnglish);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not move case");
      await loadProduct().catch(() => undefined);
    }
  }

  function handleGroupDragOver(event: DragEvent<HTMLDivElement>, key: string) {
    const current = draggingRef.current;
    if (!current) {
      return;
    }
    if (current.kind === "folder" && key === "ungrouped") {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropKey((existing) => (existing === key ? existing : key));
  }

  function handleGroupDrop(event: DragEvent<HTMLDivElement>, key: string, folder: string | null) {
    event.preventDefault();
    setDropKey(null);
    const current = draggingRef.current;
    draggingRef.current = null;
    setDragging(null);
    if (!current) {
      return;
    }
    if (current.kind === "case") {
      void moveCaseToFolder(current.id, folder);
      return;
    }
    if (key !== "ungrouped" && folder) {
      reorderFolder(current.name, folder);
    }
  }

  function clearDrag() {
    draggingRef.current = null;
    setDragging(null);
    setDropKey(null);
  }

  function caseNode(testCase: ProductCase, depth: number) {
    return (
      <ExplorerCase
        key={testCase.id}
        testCase={testCase}
        depth={depth}
        selection={selection}
        run={run}
        batch={batch}
        busy={busy}
        expanded={expandedCaseIds.has(testCase.id)}
        draggable={folderGroups.hasFolders && !busy && canEdit}
        dragging={dragging?.kind === "case" && dragging.id === testCase.id}
        onToggleRuns={() => toggleCaseExpanded(testCase.id)}
        onSelectCase={() => {
          setDraft(copyPrompt(testCase.prompt));
          setSourceEnglish(testCase.sourceEnglish);
          setSelection({ kind: "case", caseId: testCase.id });
          setTab("case");
          setRun(null);
        }}
        onDuplicate={canEdit ? () => void duplicateCase(testCase) : undefined}
        onSelectRun={(runId) => {
          setSelection({ kind: "run", caseId: testCase.id, runId });
          setTab("browser");
        }}
        onSelectStep={(runId, stepId) => {
          setSelection({ kind: "step", caseId: testCase.id, runId, stepId });
          setTab("browser");
        }}
        onCaseDragStart={(event) => {
          event.dataTransfer.setData(CASE_MIME, testCase.id);
          event.dataTransfer.setData("text/plain", `case:${testCase.id}`);
          event.dataTransfer.effectAllowed = "move";
          draggingRef.current = { kind: "case", id: testCase.id };
          setDragging({ kind: "case", id: testCase.id });
        }}
        onDragEnd={clearDrag}
      />
    );
  }

  const activeFilterCount = [personaFilter, severityFilter, categoryFilter].filter((item) => item.trim()).length;

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3">
        <div className="flex min-w-0 items-center gap-3 text-sm">
          <Link href="/" className="text-zinc-400 hover:text-zinc-100">
            Products
          </Link>
          <span className="text-zinc-600">/</span>
          <span className="truncate text-zinc-100">{product?.name ?? "…"}</span>
          {product?.baseUrl ? (
            <span className="hidden max-w-[14rem] truncate font-mono text-[11px] text-zinc-500 sm:inline" title={product.baseUrl}>
              {product.baseUrl}
            </span>
          ) : null}
          {selectedCase ? (
            <>
              <span className="text-zinc-600">/</span>
              <span className="truncate text-zinc-300">{selectedCase.title}</span>
            </>
          ) : null}
          {run ? (
            <span className={`font-mono text-xs ${statusTone(run.status)}`}>
              {run.status}
            </span>
          ) : null}
          {tally ? (
            <span className="shrink-0 font-mono text-[11px] text-zinc-400">
              {tally.done}/{tally.total} · {tally.passed} passed · {tally.failed} failed
              {batch?.stopped ? " · stopped" : ""}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {product && canEdit ? (
            <>
              <LoginPanel
                product={product}
                busy={busy}
                onSaved={(next) => setProduct(next)}
                onError={setError}
              />
              {canManage ? (
                <BaseUrlPanel
                  product={product}
                  busy={busy}
                  onSaved={(next) => setProduct(next)}
                  onError={setError}
                />
              ) : null}
              <FilesPanel
                productId={product.id}
                files={testFiles}
                busy={busy}
                onChange={setTestFiles}
                onError={setError}
              />
              <CursorToggle
                product={product}
                busy={busy}
                onSaved={(next) => setProduct(next)}
                onError={setError}
              />
              <ViewportPanel
                product={product}
                busy={busy}
                onSaved={(next) => setProduct(next)}
                onError={setError}
              />
            </>
          ) : null}
          {selectedCase && canEdit ? (
            <button
              type="button"
              disabled={busy || running || batchLive}
              onClick={() => void deleteCase(selectedCase)}
              className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-red-300 disabled:opacity-40"
            >
              Delete
            </button>
          ) : null}
          {canRun && (running || batchLive) ? (
            <button
              type="button"
              onClick={() => void stopRun()}
              className="rounded-md bg-red-300 px-3 py-1 text-xs font-medium text-zinc-950"
            >
              Stop
            </button>
          ) : selectedCase && canRun ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runCase(selectedCase)}
              className="rounded-md bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-900 disabled:opacity-40"
            >
              {busy ? "Starting…" : "Run case"}
            </button>
          ) : null}
          <UserMenu clerk={clerk} />
        </div>
      </header>

      {error ? (
        <p className="border-b border-red-900 bg-red-950 px-3 py-1.5 text-xs text-red-300" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-80 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
            <span className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
              Test cases
            </span>
            {canEdit ? (
              <CaseExplorerActions
                canDeleteAll={Boolean(product && product.cases.length > 0)}
                deleteDisabled={busy || running || batchLive}
                sampleDisabled={busy}
                onAdd={() => {
                  setDraft(emptyPrompt("/"));
                  setSourceEnglish("");
                  setSelection({ kind: "new-case" });
                  setTab("case");
                  setRun(null);
                }}
                onUpload={() => fileRef.current?.click()}
                onSample={() => void importSampleCsv()}
                onDeleteAll={() => void deleteAllCases()}
                onDeleteProduct={canManage ? () => void deleteProduct() : undefined}
              />
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="text/csv,.csv,application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void uploadCase(file);
              }
              event.target.value = "";
            }}
          />
          {product && product.cases.length > 0 ? (
            <div className="flex flex-col gap-2 border-b border-zinc-800 px-3 py-2">
              <div className="flex items-center gap-2">
                <input
                  value={caseQuery}
                  onChange={(event) => setCaseQuery(event.target.value)}
                  placeholder="Search cases"
                  aria-label="Search cases"
                  className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500"
                />
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  aria-label={filtersOpen ? "Hide filters" : "Show filters"}
                  onClick={() => setFiltersOpen((open) => !open)}
                  className={`shrink-0 text-[11px] ${
                    filtersOpen || activeFilterCount > 0
                      ? "text-zinc-200"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  Filters
                  {activeFilterCount > 0 ? (
                    <span className="ml-1 font-mono text-[10px] text-amber-300">{activeFilterCount}</span>
                  ) : null}
                </button>
              </div>
              {filtersOpen ? (
                <>
                  <select
                    value={personaFilter}
                    onChange={(event) => setPersonaFilter(event.target.value)}
                    aria-label="Filter by persona"
                    className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                  >
                    <option value="">All personas</option>
                    {personaOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={severityFilter}
                      onChange={(event) => setSeverityFilter(event.target.value)}
                      aria-label="Filter by severity"
                      className={`w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs outline-none focus:border-zinc-500 ${
                        severityFilter ? severityTone(severityFilter) : "text-zinc-100"
                      }`}
                    >
                      <option value="" className="text-zinc-100">
                        All severities
                      </option>
                      {CASE_SEVERITIES.map((severity) => (
                        <option key={severity} value={severity} className={severityTone(severity)}>
                          {severity}
                        </option>
                      ))}
                    </select>
                    <select
                      value={categoryFilter}
                      onChange={(event) => setCategoryFilter(event.target.value)}
                      aria-label="Filter by category"
                      className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                    >
                      <option value="">All categories</option>
                      {categoryOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <button
                  type="button"
                  disabled={busy || running || batchLive || !canRun || product.cases.length === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch(product.cases)}
                >
                  Run all
                </button>
                <button
                  type="button"
                  disabled={busy || running || batchLive || !canRun || visibleCases.length === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch(visibleCases)}
                >
                  Run visible
                </button>
                <button
                  type="button"
                  disabled={busy || running || batchLive || !canRun || untestedCases.length === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch(untestedCases)}
                >
                  Run untested
                </button>
              </div>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-auto py-1">
            {!product ? (
              <p className="px-3 py-2 text-xs text-zinc-500">Loading…</p>
            ) : product.cases.length === 0 ? (
              <p className="px-3 py-2 text-xs text-zinc-500">
                No cases yet. Paste English, add a case, or upload a CSV.
              </p>
            ) : visibleCases.length === 0 ? (
              <p className="px-3 py-2 text-xs text-zinc-500">
                {personaFilter || severityFilter || categoryFilter
                  ? "No cases match those filters."
                  : "No cases match that search."}
              </p>
            ) : folderGroups.hasFolders ? (
              <>
                {folderGroups.folders.map((group) => {
                  const key = group.name.toLowerCase();
                  const collapsed = collapsedFolders.has(key);
                  return (
                    <div
                      key={key}
                      onDragOver={(event) => handleGroupDragOver(event, key)}
                      onDrop={(event) => handleGroupDrop(event, key, group.name)}
                      className={dropKey === key ? "bg-zinc-800/80 ring-1 ring-inset ring-zinc-600" : undefined}
                    >
                      <FolderHeader
                        name={group.name}
                        count={group.cases.length}
                        collapsed={collapsed}
                        dropActive={dropKey === key}
                        reorderable={!busy && canEdit}
                        dragging={dragging?.kind === "folder" && dragging.name.toLowerCase() === key}
                        runDisabled={busy || running || batchLive || !canRun || group.cases.length === 0}
                        onToggle={() => toggleFolderCollapsed(group.name)}
                        onRun={() => void startBatch(group.cases)}
                        onFolderDragStart={(event) => {
                          event.dataTransfer.setData(FOLDER_MIME, group.name);
                          event.dataTransfer.setData("text/plain", `folder:${group.name}`);
                          event.dataTransfer.effectAllowed = "move";
                          draggingRef.current = { kind: "folder", name: group.name };
                          setDragging({ kind: "folder", name: group.name });
                        }}
                        onDragEnd={clearDrag}
                      />
                      {collapsed ? null : group.cases.map((testCase) => caseNode(testCase, 1))}
                    </div>
                  );
                })}
                {folderGroups.ungrouped.length > 0 || dragging?.kind === "case" ? (
                  <div
                    onDragOver={(event) => handleGroupDragOver(event, "ungrouped")}
                    onDrop={(event) => handleGroupDrop(event, "ungrouped", null)}
                    className={
                      dropKey === "ungrouped" ? "bg-zinc-800/80 ring-1 ring-inset ring-zinc-600" : undefined
                    }
                  >
                    <FolderHeader
                      name="Ungrouped"
                      count={folderGroups.ungrouped.length}
                      collapsed={collapsedFolders.has("ungrouped")}
                      dropActive={dropKey === "ungrouped"}
                      reorderable={false}
                      dragging={false}
                      runDisabled={busy || running || batchLive || !canRun || folderGroups.ungrouped.length === 0}
                      onToggle={() => toggleFolderCollapsed("ungrouped")}
                      onRun={() => void startBatch(folderGroups.ungrouped)}
                    />
                    {collapsedFolders.has("ungrouped")
                      ? null
                      : folderGroups.ungrouped.map((testCase) => caseNode(testCase, 1))}
                  </div>
                ) : null}
              </>
            ) : (
              visibleCases.map((testCase) => caseNode(testCase, 0))
            )}
          </div>
        </aside>

        <section className="relative flex min-w-0 flex-1 flex-col bg-zinc-950">
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900">
            <div className="flex min-w-0 items-center">
            <EditorTabButton
              active={tab === "case"}
              onClick={() => setTab("case")}
              label="Case"
            />
            <EditorTabButton
              active={tab === "browser"}
              onClick={() => setTab("browser")}
              label="Browser"
            />
            <EditorTabButton
              active={tab === "video"}
              onClick={() => setTab("video")}
              label="Video"
              muted={!video}
            />
            </div>
            {run ? (
              <button
                type="button"
                onClick={() => setErrorsOpen((open) => !open)}
                className={`mr-2 rounded-md px-2 py-1 text-[11px] ${
                  errorsOpen ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Errors
                {errorCounts.total > 0 ? (
                  <span className="ml-1.5 font-mono text-red-300">{errorCounts.total}</span>
                ) : null}
              </button>
            ) : null}
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {tab === "case" ? (
              <CasePane
                selection={selection}
                product={product}
                testCase={selectedCase}
                draft={draft}
                setDraft={setDraft}
                sourceEnglish={sourceEnglish}
                setSourceEnglish={setSourceEnglish}
                busy={busy}
                files={testFiles}
                folders={productFolders}
                readOnly={!canEdit}
                onSaveCase={() => void saveCase()}
              />
            ) : null}
            {tab === "browser" ? (
              <BrowserPane
                run={run}
                running={running}
                screenshot={screenshot}
                step={selectedStep}
              />
            ) : null}
            {tab === "video" ? (
              <VideoPane videoUrl={video?.url ?? null} running={running} />
            ) : null}
          </div>
          <ErrorDrawer
            open={Boolean(run) && errorsOpen}
            run={run}
            onClose={() => setErrorsOpen(false)}
            onSelectStep={(stepId) => {
              if (!selection || !("caseId" in selection) || !("runId" in selection)) {
                return;
              }
              setSelection({
                kind: "step",
                caseId: selection.caseId,
                runId: selection.runId,
                stepId,
              });
              setTab("browser");
            }}
          />
        </section>
      </div>
    </div>
  );
}

function CasePane({
  selection,
  product,
  testCase,
  draft,
  setDraft,
  sourceEnglish,
  setSourceEnglish,
  busy,
  files,
  folders,
  readOnly,
  onSaveCase,
}: {
  selection: Selection | null;
  product: Product | null;
  testCase: ProductCase | null;
  draft: CasePrompt;
  setDraft: (prompt: CasePrompt) => void;
  sourceEnglish: string;
  setSourceEnglish: (value: string) => void;
  busy: boolean;
  files: string[];
  folders: string[];
  readOnly?: boolean;
  onSaveCase: () => void;
}) {
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  async function turnIntoSteps() {
    if (!product) {
      return;
    }
    setParsing(true);
    setParseError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}/cases/parse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ english: sourceEnglish }),
      });
      const data = (await response.json()) as { prompt?: CasePrompt; error?: string };
      if (!response.ok || !data.prompt) {
        throw new Error(data.error ?? "Could not turn that English into steps");
      }
      setDraft(ensureStepIds(data.prompt));
    } catch (err: unknown) {
      setParseError(err instanceof Error ? err.message : "Could not parse English");
    } finally {
      setParsing(false);
    }
  }

  if (selection?.kind === "new-case" || testCase) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
              English
            </h2>
            <button
              type="button"
              disabled={busy || parsing || readOnly || !sourceEnglish.trim()}
              onClick={() => void turnIntoSteps()}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
            >
              {parsing ? "Parsing…" : "Turn into steps"}
            </button>
          </div>
          <p className="text-xs text-zinc-500">
            Paste the case in English, then review the What / When / Where steps before saving.
          </p>
          <textarea
            value={sourceEnglish}
            onChange={(event) => setSourceEnglish(event.target.value)}
            readOnly={readOnly}
            rows={8}
            placeholder={"Case: Schedule a virtual viewing\nWhere: /crm/viewings\nWhen: logged-in admin\nWhat:\n  1. Open /crm/viewings\n  2. Submit\nExpect:\n  - Dashboard"}
            className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500"
          />
          {parseError ? (
            <p className="text-xs text-red-300" role="alert">
              {parseError}
            </p>
          ) : null}
        </section>
        <CaseForm
          prompt={draft}
          onChange={setDraft}
          onSubmit={onSaveCase}
          busy={busy}
          readOnly={readOnly}
          submitLabel={testCase ? "Save changes" : "Save case"}
          personas={product?.loginRecipe?.personas.map((entry) => entry.name) ?? []}
          viewports={parseViewportCatalog(product?.viewport).items}
          folders={folders}
          files={files}
        />
      </div>
    );
  }

  return (
    <EmptyState
      title={product ? product.name : "Product"}
      body="Paste English, add a What / When / Where case, or parse a CSV into this product only."
    >
      <a
        href="/api/fixtures/sample-cases"
        download="sample-cases.csv"
        className="mt-3 inline-block text-xs text-zinc-400 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-200"
      >
        Download sample CSV
      </a>
    </EmptyState>
  );
}

function DuplicateIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
    >
      <rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.25" />
      <path d="M10.75 5.25V3.75A1.25 1.25 0 0 0 9.5 2.5H3.75A1.25 1.25 0 0 0 2.5 3.75V9.5a1.25 1.25 0 0 0 1.25 1.25h1.5" />
    </svg>
  );
}

const explorerActionClass =
  "block w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40";

function CaseExplorerActions({
  canDeleteAll,
  deleteDisabled,
  sampleDisabled,
  onAdd,
  onUpload,
  onSample,
  onDeleteAll,
  onDeleteProduct,
}: {
  canDeleteAll: boolean;
  deleteDisabled: boolean;
  sampleDisabled: boolean;
  onAdd: () => void;
  onUpload: () => void;
  onSample: () => void;
  onDeleteAll: () => void;
  /** Admins only; omitted for everyone else. */
  onDeleteProduct?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Case actions"
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-100"
      >
        Actions
        <span className="ml-1 text-zinc-600">▾</span>
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-1 w-40 rounded-md border border-zinc-800 bg-zinc-950 py-1 shadow-lg"
        >
          <button type="button" role="menuitem" className={explorerActionClass} onClick={() => pick(onAdd)}>
            Add case
          </button>
          <button type="button" role="menuitem" className={explorerActionClass} onClick={() => pick(onUpload)}>
            Upload CSV
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={sampleDisabled}
            className={explorerActionClass}
            onClick={() => pick(onSample)}
          >
            Sample
          </button>
          {canDeleteAll ? (
            <button
              type="button"
              role="menuitem"
              disabled={deleteDisabled}
              className={`${explorerActionClass} text-zinc-500 hover:text-red-300`}
              onClick={() => pick(onDeleteAll)}
            >
              Delete all
            </button>
          ) : null}
          {onDeleteProduct ? (
            <button
              type="button"
              role="menuitem"
              disabled={deleteDisabled}
              className={`${explorerActionClass} border-t border-zinc-800 text-zinc-500 hover:text-red-300`}
              onClick={() => pick(onDeleteProduct)}
            >
              Delete product…
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function FolderHeader({
  name,
  count,
  collapsed,
  dropActive,
  reorderable,
  dragging,
  runDisabled,
  onToggle,
  onRun,
  onFolderDragStart,
  onDragEnd,
}: {
  name: string;
  count: number;
  collapsed: boolean;
  dropActive: boolean;
  reorderable: boolean;
  dragging: boolean;
  runDisabled: boolean;
  onToggle: () => void;
  onRun: () => void;
  onFolderDragStart?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
}) {
  const dragged = useRef(false);
  return (
    <div className={`flex items-stretch ${dragging ? "opacity-50" : ""} ${dropActive ? "bg-zinc-800/40" : ""}`}>
      <button
        type="button"
        draggable={reorderable}
        onDragStart={(event) => {
          dragged.current = true;
          onFolderDragStart?.(event);
        }}
        onDragEnd={() => {
          onDragEnd?.();
          window.setTimeout(() => {
            dragged.current = false;
          }, 0);
        }}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          onToggle();
        }}
        className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800/60 ${
          reorderable ? "cursor-grab active:cursor-grabbing" : ""
        }`}
        aria-expanded={!collapsed}
      >
        <span className="w-3 text-[10px] text-zinc-600">{collapsed ? "▸" : "▾"}</span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          {name}
        </span>
        <span className="font-mono text-[10px] text-zinc-600">{count}</span>
      </button>
      <button
        type="button"
        draggable={false}
        disabled={runDisabled}
        onClick={onRun}
        className="shrink-0 px-2 text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
      >
        Run
      </button>
    </div>
  );
}

function ExplorerCase({
  testCase,
  depth,
  selection,
  run,
  batch,
  busy,
  expanded,
  draggable,
  dragging,
  onToggleRuns,
  onSelectCase,
  onDuplicate,
  onSelectRun,
  onSelectStep,
  onCaseDragStart,
  onDragEnd,
}: {
  testCase: ProductCase;
  depth: number;
  selection: Selection | null;
  run: Run | null;
  batch: Batch | null;
  busy: boolean;
  expanded: boolean;
  draggable: boolean;
  dragging: boolean;
  onToggleRuns: () => void;
  onSelectCase: () => void;
  onDuplicate?: () => void;
  onSelectRun: (runId: string) => void;
  onSelectStep: (runId: string, stepId: string) => void;
  onCaseDragStart?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}) {
  const dragged = useRef(false);
  return (
    <div
      draggable={draggable}
      onDragStart={(event) => {
        dragged.current = true;
        onCaseDragStart?.(event);
      }}
      onDragEnd={() => {
        onDragEnd?.();
        window.setTimeout(() => {
          dragged.current = false;
        }, 0);
      }}
      className={dragging ? "opacity-50" : undefined}
    >
      <div className="flex items-stretch">
        <button
          type="button"
          draggable={false}
          disabled={testCase.runs.length === 0}
          aria-label={expanded ? `Hide runs for ${testCase.title}` : `Show runs for ${testCase.title}`}
          aria-expanded={expanded}
          onClick={onToggleRuns}
          className="flex w-6 shrink-0 items-center justify-center text-[10px] text-zinc-600 hover:text-zinc-300 disabled:opacity-0"
        >
          {expanded ? "▾" : "▸"}
        </button>
        <div className="min-w-0 flex-1">
          <TreeButton
            active={selection?.kind === "case" && selection.caseId === testCase.id}
            depth={depth}
            compact
            leading={<RunStatusDot status={latestRunStatus(testCase, run, batch)} />}
            label={testCase.title}
            meta={caseRowMeta(testCase)}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              onSelectCase();
            }}
          />
        </div>
        {onDuplicate ? (
          <button
            type="button"
            draggable={false}
            disabled={busy}
            aria-label={`Duplicate ${testCase.title}`}
            title="Duplicate case"
            onClick={onDuplicate}
            className="flex w-7 shrink-0 items-center justify-center text-zinc-600 hover:text-zinc-200 disabled:opacity-40"
          >
            <DuplicateIcon />
          </button>
        ) : null}
      </div>
      {expanded
        ? testCase.runs.map((summary) => (
            <div key={summary.id}>
              <TreeButton
                active={Boolean(
                  selection && "runId" in selection && selection.runId === summary.id && selection.kind === "run",
                )}
                depth={depth + 1}
                label={`run ${shortId(summary.id)}`}
                meta={summary.status}
                metaClass={statusTone(summary.status)}
                onClick={() => onSelectRun(summary.id)}
              />
              {run && selection && "runId" in selection && selection.runId === summary.id
                ? run.steps.map((step) => (
                    <TreeButton
                      key={step.id}
                      active={selection.kind === "step" && selection.stepId === step.id}
                      depth={depth + 2}
                      label={`${stepKind(step)}  ${stepLabel(step)}`}
                      meta={stepMeta(step)}
                      metaClass={statusTone(stepMeta(step))}
                      onClick={() => onSelectStep(summary.id, step.id)}
                    />
                  ))
                : null}
            </div>
          ))
        : null}
    </div>
  );
}

function TreeButton({
  active,
  depth,
  leading,
  label,
  meta,
  metaClass,
  compact,
  onClick,
}: {
  active: boolean;
  depth: number;
  leading?: ReactNode;
  label: string;
  meta?: ReactNode;
  metaClass?: string;
  compact?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 py-1 pr-3 text-left text-xs ${
        active ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800/60"
      }`}
      style={{ paddingLeft: (compact ? 4 : 12) + depth * 14 }}
    >
      {leading}
      <span className="min-w-0 flex-1 truncate font-mono">{label}</span>
      {meta ? (
        <span className={`shrink-0 ${metaClass ?? "text-zinc-600"}`}>{meta}</span>
      ) : null}
    </button>
  );
}

function EditorTabButton({
  active,
  label,
  muted,
  onClick,
}: {
  active: boolean;
  label: string;
  muted?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 border-r border-zinc-800 px-4 text-xs ${
        active
          ? "bg-zinc-950 text-zinc-100"
          : muted
            ? "text-zinc-600 hover:text-zinc-400"
            : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
      }`}
    >
      {label}
    </button>
  );
}

function BrowserPane({
  run,
  running,
  screenshot,
  step,
}: {
  run: Run | null;
  running: boolean;
  screenshot: Artifact | undefined;
  step: Step | null;
}) {
  const assumed = run?.steps.find((item) => item.actionType === "setup")?.selector ?? undefined;
  if (!run) {
    return (
      <EmptyState
        title="No run selected"
        body="Run a case to watch the live browser. Video is generated after the session."
      />
    );
  }
  if (running) {
    return <LiveBrowser runId={run.id} step={step} assumed={assumed} />;
  }
  if (screenshot) {
    return (
      <div className="flex h-full flex-col gap-2">
        {assumed ? <p className="text-[11px] text-zinc-500">{assumed}</p> : null}
        <p className="text-xs text-zinc-500">
          {step
            ? `Step ${step.index + 1} · ${stepKind(step)} · ${stepLabel(step)}`
            : "Last captured frame"}
        </p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={screenshot.url}
          alt="Run screenshot"
          className="h-full max-h-full w-full object-contain object-top"
        />
      </div>
    );
  }
  return <EmptyState title="No browser frame" body="This run did not capture a page." />;
}

function LiveBrowser({
  runId,
  step,
  assumed,
}: {
  runId: string;
  step: Step | null;
  assumed?: string;
}) {
  const [frame, setFrame] = useState<string | null>(null);

  useEffect(() => {
    // One streamed connection per viewer; each event is the newest JPEG the worker painted.
    const source = new EventSource(`/api/runs/${runId}/frames`);
    source.addEventListener("frame", (event) => {
      const data = (event as MessageEvent<string>).data;
      if (data) {
        setFrame(`data:image/jpeg;base64,${data}`);
      }
    });
    source.addEventListener("end", () => source.close());
    return () => source.close();
  }, [runId]);

  if (!frame) {
    return (
      <EmptyState
        title="Opening browser"
        body="The live page appears as Chromium paints. Stay on Browser while the test runs."
      />
    );
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {assumed ? <p className="text-[11px] text-zinc-500">{assumed}</p> : null}
      <p className="flex items-center gap-2 text-xs text-zinc-500">
        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-400">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          Live
        </span>
        {step
          ? `Step ${step.index + 1} · ${stepKind(step)} · ${stepLabel(step)}`
          : "Chromium session"}
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={frame}
        alt="Live browser"
        className="h-full max-h-full w-full bg-black object-contain object-top"
      />
    </div>
  );
}

function VideoPane({
  videoUrl,
  running,
}: {
  videoUrl: string | null;
  running: boolean;
}) {
  if (videoUrl) {
    return (
      <video
        className="h-full w-full bg-black object-contain"
        src={videoUrl}
        controls
        playsInline
      />
    );
  }
  return (
    <EmptyState
      title={running ? "Recording after the run" : "No video yet"}
      body="Video is generated when Playwright finishes the session. Stay on Browser while the test runs."
    />
  );
}

function CursorToggle({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const on = Boolean(product.showCursor);
  const [saving, setSaving] = useState(false);

  async function toggle() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showCursor: !on }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not update cursor");
      }
      onSaved(data);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not update cursor");
    } finally {
      setSaving(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy || saving}
      onClick={() => void toggle()}
      className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
    >
      Cursor
      <span className={`ml-2 ${on ? "text-emerald-400" : "text-zinc-500"}`}>{on ? "On" : "Off"}</span>
    </button>
  );
}

function uniqueViewportSlug(name: string, items: ViewportItem[]) {
  const base = viewportSlug(name);
  const used = new Set(items.map((item) => item.slug.toLowerCase()));
  if (!used.has(base)) {
    return base;
  }
  let n = 2;
  while (used.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

function ViewportPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const catalog = parseViewportCatalog(product.viewport);
  const active = catalog.items.find((item) => item.slug === catalog.active) ?? catalog.items[0];
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [customName, setCustomName] = useState("");
  const [customWidth, setCustomWidth] = useState("390");
  const [customHeight, setCustomHeight] = useState("844");
  const [customKind, setCustomKind] = useState<ViewportKind>("phone");

  async function saveCatalog(next: ViewportCatalog) {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewport: next }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save viewport");
      }
      onSaved(data);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save viewport");
    } finally {
      setSaving(false);
    }
  }

  function setActive(slug: string) {
    void saveCatalog({ ...catalog, active: slug });
  }

  function addItem(item: ViewportItem) {
    if (catalog.items.some((entry) => entry.slug.toLowerCase() === item.slug.toLowerCase())) {
      void saveCatalog({ ...catalog, active: item.slug });
      return;
    }
    const next = { ...item, slug: uniqueViewportSlug(item.slug || item.name, catalog.items) };
    void saveCatalog({ active: next.slug, items: [...catalog.items, next] });
  }

  function removeItem(slug: string) {
    if (catalog.items.length <= 1) {
      return;
    }
    const items = catalog.items.filter((item) => item.slug !== slug);
    const activeSlug = catalog.active === slug ? items[0].slug : catalog.active;
    void saveCatalog({ active: activeSlug, items });
  }

  function addCustom() {
    const width = Number(customWidth);
    const height = Number(customHeight);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      onError("Custom viewport needs a width and height");
      return;
    }
    const name = customName.trim() || `${width}×${height}`;
    const item = customViewportItem(name, width, height, customKind);
    addItem({ ...item, slug: uniqueViewportSlug(item.slug, catalog.items) });
    setCustomName("");
  }

  const filter = query.trim().toLowerCase();
  const savedSlugs = new Set(catalog.items.map((item) => item.slug.toLowerCase()));
  const available = DEVICE_PRESETS.filter((item) => {
    if (savedSlugs.has(item.slug.toLowerCase())) {
      return false;
    }
    if (!filter) {
      return true;
    }
    return `${item.name} ${item.slug} ${item.group} ${item.width}x${item.height}`.toLowerCase().includes(filter);
  });

  const fieldClass =
    "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500";

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy || saving}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Viewport
        <span className="ml-2 text-zinc-200">{active?.name ?? "Desktop"}</span>
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 w-[26rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl">
          <p className="mb-2 text-[11px] text-zinc-500">
            Active size is the default. A case Viewport field can pick another saved device.
          </p>
          <div className="mb-3 flex flex-col gap-1">
            {catalog.items.map((item) => (
              <div key={item.slug} className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setActive(item.slug)}
                  className={`min-w-0 flex-1 rounded-md px-2 py-1 text-left text-[11px] ${
                    item.slug === catalog.active ? "bg-zinc-100 text-zinc-900" : "bg-zinc-800 text-zinc-300"
                  }`}
                >
                  {item.name}
                  <span className="ml-2 text-zinc-500">
                    {item.width}×{item.height}
                  </span>
                </button>
                {catalog.items.length > 1 ? (
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`Remove ${item.name}`}
                    onClick={() => removeItem(item.slug)}
                    className="px-1 text-[11px] text-zinc-500 hover:text-red-300"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <label className="mb-2 flex flex-col gap-1">
            <span className="text-[11px] text-zinc-500">Add from catalog</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="iPhone 13, iPad, Z Fold…"
              className={fieldClass}
            />
          </label>
          <div className="mb-3 max-h-36 overflow-auto">
            {available.slice(0, 12).map((item) => (
              <button
                key={item.slug}
                type="button"
                disabled={saving}
                onClick={() => {
                  addItem(item);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] text-zinc-300 hover:bg-zinc-800"
              >
                <span>{item.name}</span>
                <span className="text-zinc-600">
                  {item.width}×{item.height}
                </span>
              </button>
            ))}
            {available.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-zinc-600">No matching devices</p>
            ) : null}
          </div>
          <div className="grid grid-cols-[1fr_4.5rem_4.5rem_5.5rem_auto] items-end gap-1">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">Custom</span>
              <input
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder="Kiosk"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">W</span>
              <input
                value={customWidth}
                onChange={(event) => setCustomWidth(event.target.value)}
                inputMode="numeric"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">H</span>
              <input
                value={customHeight}
                onChange={(event) => setCustomHeight(event.target.value)}
                inputMode="numeric"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">Kind</span>
              <select
                value={customKind}
                onChange={(event) => setCustomKind(event.target.value as ViewportKind)}
                className={fieldClass}
              >
                {VIEWPORT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={addCustom}
              className="rounded-md bg-zinc-800 px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
            >
              Add
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BaseUrlPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(product.baseUrl);

  useEffect(() => {
    setDraft(product.baseUrl);
  }, [product.id, product.baseUrl]);

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: draft.trim() }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save base URL");
      }
      onSaved(data);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save base URL");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Base URL
      </button>
      {open ? (
        <form
          className="absolute right-0 z-20 mt-2 w-[22rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
            Origin for runs
            <input
              required
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="https://app.example.com"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            />
          </label>
          <p className="mt-2 text-[11px] leading-snug text-zinc-500">
            Saved sessions may not apply on a new host. Clear Login if the origin changed.
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(product.baseUrl);
                setOpen(false);
              }}
              className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !draft.trim()}
              className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-900 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function loginStatus(catalog: RedactedLoginCatalog | null) {
  const personas = catalog?.personas ?? [];
  if (personas.length === 0) {
    return { label: "Not configured", tone: "text-zinc-500" };
  }
  const sessions = personas.filter((entry) => entry.recipe.storageStateReady).length;
  if (sessions > 0) {
    return {
      label: sessions === 1 ? "Session saved" : `${sessions} sessions`,
      tone: "text-emerald-400",
    };
  }
  if (personas.some((entry) => entry.recipe.hasPassword || entry.recipe.kind === "credentials")) {
    return { label: `${personas.length} login${personas.length === 1 ? "" : "s"}`, tone: "text-amber-300" };
  }
  return { label: "Not configured", tone: "text-zinc-500" };
}

type LoginDraft = {
  name: string;
  loginUrl: string;
  username: string;
  password: string;
  successSelector: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  hasPassword: boolean;
};

function draftsFromCatalog(catalog: RedactedLoginCatalog | null): LoginDraft[] {
  return (catalog?.personas ?? []).map((entry) => ({
    name: entry.name,
    loginUrl: entry.recipe.loginUrl ?? "/login",
    username: entry.recipe.username ?? "",
    password: "",
    successSelector: entry.recipe.successSelector ?? "",
    usernameSelector: entry.recipe.usernameSelector ?? "",
    passwordSelector: entry.recipe.passwordSelector ?? "",
    submitSelector: entry.recipe.submitSelector ?? "",
    hasPassword: entry.recipe.hasPassword,
  }));
}

function LoginPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const catalog = product.loginRecipe;
  const [drafts, setDrafts] = useState<LoginDraft[]>(() => draftsFromCatalog(catalog));
  const [selected, setSelected] = useState(0);
  const status = loginStatus(catalog);
  const current = drafts[selected];

  useEffect(() => {
    const next = draftsFromCatalog(product.loginRecipe);
    setDrafts(next);
    setSelected((index) => Math.min(index, Math.max(next.length - 1, 0)));
  }, [product.id, product.loginRecipe]);

  function updateCurrent(patch: Partial<LoginDraft>) {
    setDrafts((rows) => rows.map((row, index) => (index === selected ? { ...row, ...patch } : row)));
  }

  async function saveLogin() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginRecipe: {
            personas: drafts
              .filter((draft) => draft.name.trim())
              .map((draft) => ({
                name: draft.name.trim(),
                recipe: {
                  kind: "credentials",
                  loginUrl: draft.loginUrl,
                  username: draft.username,
                  ...(draft.password ? { password: draft.password } : {}),
                  ...(draft.usernameSelector.trim() ? { usernameSelector: draft.usernameSelector.trim() } : {}),
                  ...(draft.passwordSelector.trim() ? { passwordSelector: draft.passwordSelector.trim() } : {}),
                  ...(draft.submitSelector.trim() ? { submitSelector: draft.submitSelector.trim() } : {}),
                  ...(draft.successSelector.trim() ? { successSelector: draft.successSelector.trim() } : {}),
                },
              })),
          },
        }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save login");
      }
      onSaved(data);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save login");
    } finally {
      setSaving(false);
    }
  }

  async function clearLogin() {
    const confirmed = window.confirm("Clear all saved logins and sessions for this product?");
    if (!confirmed) {
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginRecipe: {} }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not clear login");
      }
      onSaved(data);
      setDrafts([]);
      setSelected(0);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not clear login");
    } finally {
      setSaving(false);
    }
  }

  const fieldClass =
    "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500";

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Login
        <span className={`ml-2 ${status.tone}`}>{status.label}</span>
      </button>
      {open ? (
        <form
          className="absolute right-0 z-20 mt-2 w-[26rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void saveLogin();
          }}
        >
          <p className="mb-2 text-[11px] text-zinc-500">
            Named logins. A case persona picks which session to reuse.
          </p>
          <div className="mb-2 flex flex-wrap gap-1">
            {drafts.map((draft, index) => (
              <button
                key={`${draft.name}-${index}`}
                type="button"
                onClick={() => setSelected(index)}
                className={`rounded-md px-2 py-1 text-[11px] ${
                  index === selected ? "bg-zinc-100 text-zinc-900" : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {draft.name || "untitled"}
              </button>
            ))}
            <button
              type="button"
              className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
              onClick={() => {
                setDrafts((rows) => [
                  ...rows,
                  {
                    name: rows.length === 0 ? "owner" : `persona ${rows.length + 1}`,
                    loginUrl: "/login",
                    username: "",
                    password: "",
                    successSelector: "",
                    usernameSelector: "",
                    passwordSelector: "",
                    submitSelector: "",
                    hasPassword: false,
                  },
                ]);
                setSelected(drafts.length);
              }}
            >
              Add
            </button>
          </div>
          {current ? (
            <div className="max-h-[24rem] overflow-y-auto pr-1">
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Persona name</span>
                <input
                  required
                  value={current.name}
                  onChange={(event) => updateCurrent({ name: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Login URL</span>
                <input
                  required
                  value={current.loginUrl}
                  onChange={(event) => updateCurrent({ loginUrl: event.target.value })}
                  placeholder="/login"
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Username</span>
                <input
                  required
                  value={current.username}
                  onChange={(event) => updateCurrent({ username: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Username field (optional)</span>
                <input
                  value={current.usernameSelector}
                  onChange={(event) => updateCurrent({ usernameSelector: event.target.value })}
                  placeholder="Email, #email"
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Password</span>
                <input
                  type="password"
                  required={!current.hasPassword}
                  value={current.password}
                  onChange={(event) => updateCurrent({ password: event.target.value })}
                  placeholder={current.hasPassword ? "Leave blank to keep current" : "Password"}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Password field (optional)</span>
                <input
                  value={current.passwordSelector}
                  onChange={(event) => updateCurrent({ passwordSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Sign-in button (optional)</span>
                <input
                  value={current.submitSelector}
                  onChange={(event) => updateCurrent({ submitSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-3 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Success selector (optional)</span>
                <input
                  value={current.successSelector}
                  onChange={(event) => updateCurrent({ successSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <button
                type="button"
                className="mb-3 text-[11px] text-zinc-400 hover:text-red-300"
                onClick={() => {
                  setDrafts((rows) => rows.filter((_, index) => index !== selected));
                  setSelected((index) => Math.max(index - 1, 0));
                }}
              >
                Remove this persona
              </button>
            </div>
          ) : (
            <p className="mb-3 text-[11px] text-zinc-500">Add a persona to save credentials.</p>
          )}
          <div className="flex justify-between gap-2">
            {catalog ? (
              <button
                type="button"
                disabled={saving}
                className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-red-300 disabled:opacity-40"
                onClick={() => void clearLogin()}
              >
                Clear all
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving || drafts.length === 0}
                className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-900 disabled:opacity-40"
              >
                {saving ? "Saving…" : "Save logins"}
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}

function formatClock(value?: string) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function flowErrorText(step: Step) {
  return [
    `Step ${step.index + 1} · ${stepKind(step)} ${stepLabel(step)}`.trim(),
    step.error,
  ]
    .filter(Boolean)
    .join("\n");
}

function consoleErrorText(entry: ConsoleError) {
  return [
    [entry.level ?? "error", formatClock(entry.timestamp)].filter(Boolean).join(" · "),
    entry.text,
    entry.url,
  ]
    .filter(Boolean)
    .join("\n");
}

function networkErrorText(entry: NetworkFailure) {
  return [
    `${entry.method} ${entry.status ?? "failed"}${
      formatClock(entry.timestamp) ? ` · ${formatClock(entry.timestamp)}` : ""
    }`,
    entry.url,
  ].join("\n");
}

function allErrorsText(
  orphanNote: string | null,
  flowSteps: Step[],
  consoleErrors: ConsoleError[],
  networkFailures: NetworkFailure[],
) {
  const sections: string[] = [];
  const flow = [...(orphanNote ? [orphanNote] : []), ...flowSteps.map(flowErrorText)];
  if (flow.length) {
    sections.push(["Flow", ...flow].join("\n\n"));
  }
  if (consoleErrors.length) {
    sections.push(["Console", ...consoleErrors.map(consoleErrorText)].join("\n\n"));
  }
  if (networkFailures.length) {
    sections.push(["Network", ...networkFailures.map(networkErrorText)].join("\n\n"));
  }
  return sections.join("\n\n");
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy(event: { preventDefault(): void; stopPropagation(): void }) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_200);
    } catch {
      /* clipboard may be blocked */
    }
  }

  return (
    <button
      type="button"
      className="shrink-0 text-[11px] text-zinc-500 hover:text-zinc-200"
      onClick={copy}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

function ErrorDrawer({
  open,
  run,
  onClose,
  onSelectStep,
}: {
  open: boolean;
  run: Run | null;
  onClose: () => void;
  onSelectStep: (stepId: string) => void;
}) {
  useEffect(() => {
    if (!open) {
      return;
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const flowSteps = run?.steps.filter(isFlowFailure) ?? [];
  const consoleErrors = asList<ConsoleError>(run?.consoleErrors);
  const networkFailures = asList<NetworkFailure>(run?.networkFailures);
  const orphanNote = run?.problemNote && flowSteps.length === 0 ? run.problemNote : null;
  const empty =
    !run || (flowSteps.length === 0 && !orphanNote && consoleErrors.length === 0 && networkFailures.length === 0);
  const report = empty ? "" : allErrorsText(orphanNote, flowSteps, consoleErrors, networkFailures);

  return (
    <>
      <button
        type="button"
        aria-label="Close errors"
        onClick={onClose}
        className={`absolute inset-0 z-20 bg-black/40 transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <aside
        className={`absolute inset-y-0 right-0 z-30 flex w-80 flex-col border-l border-zinc-800 bg-zinc-900 shadow-2xl transition-transform duration-200 ${
          open ? "translate-x-0" : "pointer-events-none translate-x-full"
        }`}
      >
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800 px-3">
          <span className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Run errors
          </span>
          <div className="flex items-center gap-3">
            {report ? <CopyButton text={report} label="Copy all" /> : null}
            <button type="button" className="text-[11px] text-zinc-400 hover:text-zinc-200" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3">
          {empty ? (
            <p className="text-xs text-zinc-500">No errors on this run.</p>
          ) : (
            <div className="flex flex-col gap-5">
              <ErrorSection title="Flow" count={flowSteps.length + (orphanNote ? 1 : 0)}>
                {orphanNote ? (
                  <div className="flex items-start justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2">
                    <p className="min-w-0 text-xs leading-5 text-red-300">{orphanNote}</p>
                    <CopyButton text={orphanNote} />
                  </div>
                ) : null}
                {flowSteps.map((step) => (
                  <div
                    key={step.id}
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2 hover:border-zinc-600"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectStep(step.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="font-mono text-[11px] text-zinc-400">
                        Step {step.index + 1} · {stepKind(step)} {stepLabel(step)}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-red-300">{step.error}</p>
                    </button>
                    <CopyButton text={flowErrorText(step)} />
                  </div>
                ))}
              </ErrorSection>
              <ErrorSection title="Console" count={consoleErrors.length}>
                {consoleErrors.map((entry, index) => (
                  <div
                    key={`${entry.timestamp ?? "c"}-${index}`}
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-zinc-500">
                        {[entry.level ?? "error", formatClock(entry.timestamp)].filter(Boolean).join(" · ")}
                      </p>
                      <p className="mt-1 text-xs leading-5 break-words text-red-300">{entry.text}</p>
                      {entry.url ? (
                        <p className="mt-1 break-all font-mono text-[10px] text-zinc-600">{entry.url}</p>
                      ) : null}
                    </div>
                    <CopyButton text={consoleErrorText(entry)} />
                  </div>
                ))}
              </ErrorSection>
              <ErrorSection title="Network" count={networkFailures.length}>
                {networkFailures.map((entry, index) => (
                  <div
                    key={`${entry.url}-${index}`}
                    className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-zinc-500">
                        {entry.method} {entry.status ?? "failed"}
                        {formatClock(entry.timestamp) ? ` · ${formatClock(entry.timestamp)}` : ""}
                      </p>
                      <p className="mt-1 break-all font-mono text-[11px] text-red-300">{entry.url}</p>
                    </div>
                    <CopyButton text={networkErrorText(entry)} />
                  </div>
                ))}
              </ErrorSection>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function ErrorSection({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
        {title}
        <span className="ml-1.5 font-mono text-zinc-400">{count}</span>
      </h3>
      {children}
    </section>
  );
}

function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full items-center justify-center">
      <div className="max-w-sm text-center">
        <p className="text-sm font-medium text-zinc-200">{title}</p>
        <p className="mt-1 text-xs leading-5 text-zinc-500">{body}</p>
        {children}
      </div>
    </div>
  );
}
