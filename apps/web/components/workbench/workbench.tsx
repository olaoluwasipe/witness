"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { CASE_SEVERITIES, type CasePrompt } from "@witnessai/schema";
import { emptyPrompt } from "@/components/case-form";
import { FilesPanel } from "@/components/files-panel";
import { UserMenu } from "@/components/user-menu";
import { useBatchSync, useRunPolling } from "./use-run-polling";
import { ALL_GROUP, UNGROUPED_GROUP, useCaseList, type ScopeKey } from "./use-case-list";
import { useProductData } from "./use-product-data";
import { forgetProduct, rememberProduct } from "@/lib/recents";
import type { CaseDetail, ProductCase, Run, Selection, EditorTab } from "./types";
import { postCases, patchCase } from "./api";
import { CaseExplorerActions, FolderHeader, ExplorerCase } from "./explorer";
import { CasePane, EditorTabButton } from "./case-pane";
import { BrowserPane, VideoPane, ErrorDrawer } from "./run-view";
import { ShareMenu } from "./share-menu";
import { SchedulesPanel } from "./schedules-panel";
import { Recorder, type RecordBase } from "./recorder";
import { GettingStarted, setupPending } from "./getting-started";
import { CursorToggle, ViewportPanel, BaseUrlPanel, LoginPanel, SlackPanel, SettingsMenu } from "./product-settings";
import { statusTone, severityTone, LIVE_RUN_STATUSES, TERMINAL_RUN_STATUSES, screenshotFor, isCsvFile, runErrorCounts, caseFolderName, CASE_MIME, FOLDER_MIME, moveFolderName, batchTally, copyPrompt, nextCopyTitle, duplicatePrompt } from "./helpers";

export function Workbench({ productId, clerk }: { productId: string; clerk: boolean }) {
  const {
    product,
    setProduct,
    folderOrder,
    setFolderOrder,
    saveFolderOrder,
    loadProduct,
    testFiles,
    setTestFiles,
    loadTestFiles,
  } = useProductData(productId);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [tab, setTab] = useState<EditorTab>("case");
  const [errorsOpen, setErrorsOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<CasePrompt>(emptyPrompt("/"));
  const [sourceEnglish, setSourceEnglish] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState<
    { kind: "case"; id: string } | { kind: "folder"; name: string } | null
  >(null);
  const draggingRef = useRef<typeof dragging>(null);
  const [expandedCaseIds, setExpandedCaseIds] = useState<Set<string>>(() => new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(() => new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    rememberProduct(productId);
    void loadProduct()
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Load failed");
      });
    void loadTestFiles();
  }, [loadProduct, loadTestFiles, productId]);

  useEffect(() => {
    setFiltersOpen(false);
    draggingRef.current = null;
    setDragging(null);
    setDropKey(null);
  }, [productId]);

  const {
    caseQuery,
    setCaseQuery,
    personaFilter,
    setPersonaFilter,
    severityFilter,
    setSeverityFilter,
    categoryFilter,
    setCategoryFilter,
    searching,
    facets,
    folderGroups,
    loadedCases,
    personaOptions,
    categoryOptions,
    productFolders,
    listError,
    reload: reloadCases,
    loadGroup,
    refreshCaseRuns,
    moveRowLocally,
    revealCase,
    fetchCaseIds,
  } = useCaseList(product, folderOrder, collapsedFolders);

  const selectedCaseId = selection && "caseId" in selection ? selection.caseId : null;
  const [selectedCase, setSelectedCase] = useState<CaseDetail | null>(null);

  async function fetchCaseDetail(caseId: string) {
    const response = await fetch(`/api/cases/${caseId}`, { cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as CaseDetail & { error?: string };
    if (!response.ok) {
      throw new Error(data.error ?? "Could not load the case");
    }
    return data;
  }

  // The open case's prompt and English load on selection; rows carry only what the list shows.
  useEffect(() => {
    setSelectedCase((current) => (current?.id === selectedCaseId ? current : null));
    if (!selectedCaseId) {
      return;
    }
    let cancelled = false;
    void fetchCaseDetail(selectedCaseId)
      .then((detail) => {
        if (!cancelled) {
          setSelectedCase(detail);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load the case");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCaseId]);

  // The open case always has a row, even when it is past the loaded pages.
  useEffect(() => {
    if (selectedCaseId && facets && !loadedCases.some((item) => item.id === selectedCaseId)) {
      void revealCase(selectedCaseId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-check when the selection or list resets
  }, [selectedCaseId, facets]);

  // Nothing selected yet (first load): open the first case the explorer shows.
  useEffect(() => {
    if (selection || !facets || setupPending(productId, facets, canEdit)) {
      return;
    }
    const first = folderGroups.hasFolders
      ? (folderGroups.folders.map((folder) => folder.group?.cases[0]).find(Boolean) ??
        folderGroups.ungrouped.group?.cases[0])
      : folderGroups.flat?.cases[0];
    if (first) {
      setSelection({ kind: "case", caseId: first.id });
    }
  }, [selection, facets, folderGroups]);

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

  const selectedRunId =
    selection?.kind === "run" || selection?.kind === "step" ? selection.runId : null;
  const { run, setRun, poll } = useRunPolling({ selectedRunId, selection, refreshCaseRuns, setError });
  const runId = run?.id;
  const runStatus = run?.status;
  const [batch, setBatch] = useBatchSync(run, loadedCases, (caseIds) => void refreshCaseRuns(caseIds));

  // After a refresh, pick up your batch on this product if it is still running.
  const canRunProduct = product?.canRun === true;
  useEffect(() => {
    if (!canRunProduct) {
      return;
    }
    let cancelled = false;
    void fetch(`/api/targets/${productId}/runs`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { batch?: { id: string; items: Array<{ caseId: string; runId: string; status: string }> } | null } | null) => {
        const active = data?.batch;
        if (cancelled || !active || active.items.length === 0) {
          return;
        }
        setBatch((current) => current ?? { suiteRunId: active.id, items: active.items, stopped: false });
        const current =
          active.items.find((item) => item.status === "running") ??
          active.items.find((item) => LIVE_RUN_STATUSES.includes(item.status));
        if (current) {
          setExpandedCaseIds((ids) => new Set(ids).add(current.caseId));
          setSelection({ kind: "run", caseId: current.caseId, runId: current.runId });
          setTab("browser");
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [productId, canRunProduct, setBatch]);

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
  /** Open recorder; `base` when re-recording a saved case. */
  const [recording, setRecording] = useState<{ base?: RecordBase } | null>(null);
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
      await reloadCases();
      if (id) {
        if (id === existingId) {
          setSelectedCase(await fetchCaseDetail(id));
        }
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
      await reloadCases();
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
      await reloadCases();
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
      const [detail, titles] = await Promise.all([
        fetchCaseDetail(testCase.id),
        fetch(`/api/targets/${productId}/cases?view=titles&q=${encodeURIComponent(testCase.title)}`, {
          cache: "no-store",
        })
          .then((response) => response.json() as Promise<{ titles?: string[] }>)
          .then((data) => data.titles ?? []),
      ]);
      const prompt = duplicatePrompt(detail.prompt, nextCopyTitle(testCase.title, titles));
      const created = await postCases(productId, { prompt });
      await reloadCases();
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

  /** Re-record a saved case from one of its steps (null: choose in the recorder). */
  async function rerecordCase(caseId: string, fromStepId: string | null) {
    try {
      const detail = await fetchCaseDetail(caseId);
      setErrorsOpen(false);
      setRecording({ base: { caseId, prompt: copyPrompt(detail.prompt), fromStepId } });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not open the case");
    }
  }

  async function saveRecordedCase(prompt: CasePrompt, caseId?: string) {
    if (caseId) {
      await patchCase(caseId, prompt, undefined, { englishFromSteps: true });
      setRecording(null);
      const detail = await fetchCaseDetail(caseId);
      await refreshCaseRuns([caseId]);
      setSelection({ kind: "case", caseId });
      setSelectedCase(detail);
      setDraft(copyPrompt(detail.prompt));
      setSourceEnglish(detail.sourceEnglish);
      setTab("case");
      return;
    }
    const created = await postCases(productId, { prompt });
    await reloadCases();
    setRecording(null);
    if (created[0]) {
      setDraft(copyPrompt(prompt));
      setSourceEnglish("");
      setSelection({ kind: "case", caseId: created[0] });
      setTab("case");
      setRun(null);
      void revealCase(created[0]);
    }
  }

  async function deleteCase(testCase: { id: string; title: string }) {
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
      const next = await reloadCases();
      setRun(null);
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
    if (!product || !facets || facets.total === 0) {
      return;
    }
    const count = facets.total;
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
      await reloadCases();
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
    const caseTotal = facets?.total ?? 0;
    const typed = window.prompt(
      `Delete the product “${product.name}” with ${caseTotal === 1 ? "its 1 test case" : `all ${caseTotal} test cases`}, their runs and videos, saved logins, and files? This cannot be undone.\n\nType the product name to confirm.`,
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
      // A server-side batch stops as a whole, which also stops runs the page never saw.
      const suiteRunId = batch?.suiteRunId;
      const stops = suiteRunId ? [`/api/suite-runs/${suiteRunId}/cancel`] : ids.map((id) => `/api/runs/${id}/cancel`);
      const finalStatus = new Map<string, string>();
      await Promise.all(
        stops.map(async (url) => {
          const response = await fetch(url, { method: "POST" });
          const data = (await response.json()) as {
            error?: string;
            cases?: Array<{ runId: string; status: string }>;
          };
          if (!response.ok) {
            throw new Error(data.error ?? "Could not stop the run");
          }
          for (const item of data.cases ?? []) {
            finalStatus.set(item.runId, item.status);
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
          // The server's word where it gave one (a run may have passed just before Stop).
          items: current.items.map((item) => {
            const status = finalStatus.get(item.runId);
            if (status) {
              return { ...item, status };
            }
            return TERMINAL_RUN_STATUSES.includes(item.status) ? item : { ...item, status: "cancelled" };
          }),
        };
      });
      // Fresh row run lists, so a stale "running" on a row cannot reopen the batch.
      void refreshCaseRuns(batch ? batch.items.map((item) => item.caseId) : run?.caseId ? [run.caseId] : []);
      if (run && ids.includes(run.id)) {
        await poll(run.id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not stop the run");
    }
  }

  async function startBatch(scope: { key?: ScopeKey; filtered: boolean; untested?: boolean }) {
    setError(null);
    let ids: string[];
    try {
      const found = await fetchCaseIds(scope);
      if (found.total > 100) {
        setError(`Run at most 100 cases at a time (${found.total} match). Narrow it with search, filters, or a folder.`);
        return;
      }
      ids = found.ids;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not list cases");
      return;
    }
    if (ids.length === 0) {
      return;
    }
    if (ids.length > 8 && !window.confirm(`Run ${ids.length} cases? They queue and run one at a time.`)) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`/api/targets/${productId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caseIds: ids }),
      });
      const data = (await response.json()) as {
        suiteRunId?: string;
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
      setBatch({ items, stopped: false, suiteRunId: data.suiteRunId });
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

  async function runCase(testCase: { id: string }) {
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
    const testCase = loadedCases.find((item) => item.id === caseId);
    if (!testCase) {
      return;
    }
    const current = caseFolderName(testCase);
    const next = folder?.trim() ?? "";
    if (current.toLowerCase() === next.toLowerCase()) {
      return;
    }
    moveRowLocally(caseId, next || null);
    if (selectedCaseId === caseId) {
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
      const detail = await fetchCaseDetail(caseId);
      const prompt = copyPrompt(detail.prompt);
      if (next) {
        prompt.when.folder = next;
      } else {
        delete prompt.when.folder;
      }
      await patchCase(caseId, prompt, detail.sourceEnglish);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not move case");
    }
    await reloadCases();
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

  function groupRows(
    key: ScopeKey,
    group: { cases: ProductCase[]; nextCursor: string | null; loading: boolean } | null,
    count: number,
    depth: number,
  ) {
    if (!group || (group.loading && group.cases.length === 0)) {
      return <p className={`py-1 text-[11px] text-zinc-600 ${depth ? "pl-7" : "px-3"}`}>Loading…</p>;
    }
    return (
      <>
        {group.cases.map((testCase) => caseNode(testCase, depth))}
        {group.nextCursor ? (
          <button
            type="button"
            disabled={group.loading}
            onClick={() => void loadGroup(key, true)}
            className={`w-full py-1 text-left text-[11px] text-zinc-500 hover:text-zinc-200 disabled:opacity-50 ${
              depth ? "pl-7" : "px-3"
            }`}
          >
            {group.loading ? "Loading…" : `Show more (${count - group.cases.length} left)`}
          </button>
        ) : null}
      </>
    );
  }

  const activeFilterCount = [personaFilter, severityFilter, categoryFilter].filter((item) => item.trim()).length;

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      {recording && product ? (
        <Recorder
          product={product}
          folders={facets?.folders.map((folder) => folder.name) ?? []}
          base={recording.base}
          onClose={() => setRecording(null)}
          onSave={saveRecordedCase}
        />
      ) : null}
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3">
        <div className="flex min-w-0 items-center gap-3 overflow-hidden text-sm">
          <Link href="/" className="shrink-0 text-zinc-400 hover:text-zinc-100">
            Products
          </Link>
          <span className="text-zinc-600">/</span>
          <span className="truncate text-zinc-100">{product?.name ?? "…"}</span>
          {product?.baseUrl ? (
            <span className="hidden max-w-[14rem] truncate font-mono text-[11px] text-zinc-500 xl:inline" title={product.baseUrl}>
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
        {/* Settings never wrap or shrink; the product and case names truncate instead. */}
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          {product && canEdit ? (
            <>
              <LoginPanel
                product={product}
                busy={busy}
                onSaved={(next) => setProduct(next)}
                onError={setError}
              />
              <SchedulesPanel
                product={product}
                folders={facets?.folders.map((folder) => folder.name) ?? []}
                canManage={canManage}
                onError={setError}
              />
              <SettingsMenu>
                {canManage ? (
                  <BaseUrlPanel
                    product={product}
                    busy={busy}
                    onSaved={(next) => setProduct(next)}
                    onError={setError}
                  />
                ) : null}
                {canManage ? (
                  <SlackPanel product={product} busy={busy} onSaved={(next) => setProduct(next)} onError={setError} />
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
              </SettingsMenu>
            </>
          ) : null}
          {selectedCase ? (
            <a
              href={`/api/cases/${selectedCase.id}/playwright`}
              download
              title="Download this case as a Playwright test (.spec.ts)"
              className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100"
            >
              Export
            </a>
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
            <>
            {canEdit ? (
              <button
                type="button"
                disabled={busy}
                title="Replay this case up to a step, then record the rest by clicking"
                onClick={() => void rerecordCase(selectedCase.id, null)}
                className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
              >
                Re-record
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void runCase(selectedCase)}
              className="rounded-md bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-900 disabled:opacity-40"
            >
              {busy ? "Starting…" : "Run case"}
            </button>
            </>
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
                canDeleteAll={Boolean(facets && facets.total > 0)}
                deleteDisabled={busy || running || batchLive}
                sampleDisabled={busy}
                onAdd={() => {
                  setDraft(emptyPrompt("/"));
                  setSourceEnglish("");
                  setSelection({ kind: "new-case" });
                  setTab("case");
                  setRun(null);
                }}
                onRecord={canRunProduct ? () => setRecording({}) : undefined}
                onUpload={() => fileRef.current?.click()}
                onSample={() => void importSampleCsv()}
                onDeleteAll={() => void deleteAllCases()}
                onDeleteProduct={canManage ? () => void deleteProduct() : undefined}
                exportHref={facets && facets.total > 0 ? `/api/targets/${productId}/playwright` : undefined}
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
          {product && facets && facets.total > 0 ? (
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
                  disabled={busy || running || batchLive || !canRun || facets.total === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch({ filtered: false })}
                >
                  Run all
                </button>
                <button
                  type="button"
                  disabled={busy || running || batchLive || !canRun || searching || facets.matching === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch({ filtered: true })}
                >
                  Run visible
                </button>
                <button
                  type="button"
                  disabled={busy || running || batchLive || !canRun || facets.untested === 0}
                  className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
                  onClick={() => void startBatch({ filtered: false, untested: true })}
                >
                  Run untested
                </button>
              </div>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-auto py-1">
            {listError ? (
              <p className="px-3 py-2 text-xs text-red-300" role="alert">
                {listError}{" "}
                <button type="button" className="underline" onClick={() => void reloadCases()}>
                  Retry
                </button>
              </p>
            ) : null}
            {!product || !facets ? (
              listError ? null : <p className="px-3 py-2 text-xs text-zinc-500">Loading…</p>
            ) : facets.total === 0 ? (
              <p className="px-3 py-2 text-xs text-zinc-500">
                No cases yet. Paste English, add a case, or upload a CSV.
              </p>
            ) : facets.matching === 0 ? (
              <p className="px-3 py-2 text-xs text-zinc-500">
                {personaFilter || severityFilter || categoryFilter
                  ? "No cases match those filters."
                  : "No cases match that search."}
              </p>
            ) : folderGroups.hasFolders ? (
              <>
                {folderGroups.folders.map((folder) => {
                  const key = folder.key;
                  const collapsed = collapsedFolders.has(key);
                  return (
                    <div
                      key={key}
                      onDragOver={(event) => handleGroupDragOver(event, key)}
                      onDrop={(event) => handleGroupDrop(event, key, folder.name)}
                      className={dropKey === key ? "bg-zinc-800/80 ring-1 ring-inset ring-zinc-600" : undefined}
                    >
                      <FolderHeader
                        name={folder.name}
                        count={folder.count}
                        collapsed={collapsed}
                        dropActive={dropKey === key}
                        reorderable={!busy && canEdit}
                        dragging={dragging?.kind === "folder" && dragging.name.toLowerCase() === key}
                        runDisabled={busy || running || batchLive || !canRun || searching || folder.count === 0}
                        onToggle={() => toggleFolderCollapsed(folder.name)}
                        onRun={() => void startBatch({ key, filtered: true })}
                        onFolderDragStart={(event) => {
                          event.dataTransfer.setData(FOLDER_MIME, folder.name);
                          event.dataTransfer.setData("text/plain", `folder:${folder.name}`);
                          event.dataTransfer.effectAllowed = "move";
                          draggingRef.current = { kind: "folder", name: folder.name };
                          setDragging({ kind: "folder", name: folder.name });
                        }}
                        onDragEnd={clearDrag}
                      />
                      {collapsed ? null : groupRows(key, folder.group, folder.count, 1)}
                    </div>
                  );
                })}
                {folderGroups.ungrouped.count > 0 || dragging?.kind === "case" ? (
                  <div
                    onDragOver={(event) => handleGroupDragOver(event, UNGROUPED_GROUP)}
                    onDrop={(event) => handleGroupDrop(event, UNGROUPED_GROUP, null)}
                    className={
                      dropKey === UNGROUPED_GROUP ? "bg-zinc-800/80 ring-1 ring-inset ring-zinc-600" : undefined
                    }
                  >
                    <FolderHeader
                      name="Ungrouped"
                      count={folderGroups.ungrouped.count}
                      collapsed={collapsedFolders.has(UNGROUPED_GROUP)}
                      dropActive={dropKey === UNGROUPED_GROUP}
                      reorderable={false}
                      dragging={false}
                      runDisabled={
                        busy || running || batchLive || !canRun || searching || folderGroups.ungrouped.count === 0
                      }
                      onToggle={() => toggleFolderCollapsed(UNGROUPED_GROUP)}
                      onRun={() => void startBatch({ key: UNGROUPED_GROUP, filtered: true })}
                    />
                    {collapsedFolders.has(UNGROUPED_GROUP)
                      ? null
                      : groupRows(UNGROUPED_GROUP, folderGroups.ungrouped.group, folderGroups.ungrouped.count, 1)}
                  </div>
                ) : null}
              </>
            ) : (
              groupRows(ALL_GROUP, folderGroups.flat, facets.matching, 0)
            )}
          </div>
        </aside>

        <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950">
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
            <div className="flex items-center">
            {run && runStatus === "passed" ? (
              <a
                href={`/runs/${run.id}/guide`}
                target="_blank"
                rel="noreferrer"
                title="This run as a step-by-step guide with screenshots"
                className="mr-1 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
              >
                Guide
              </a>
            ) : null}
            {run && canRun && runStatus && TERMINAL_RUN_STATUSES.includes(runStatus) ? <ShareMenu runId={run.id} /> : null}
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
                historyKey={`${loadedCases.find((entry) => entry.id === selectedCase?.id)?.runs[0]?.id ?? ""}|${run?.id ?? ""}:${run?.status ?? ""}`}
                selectedRunId={selectedRunId}
                onOpenRun={(runId) => {
                  if (selectedCase) setSelection({ kind: "run", caseId: selectedCase.id, runId });
                }}
                emptyState={
                  product && facets
                    ? (fallback) => (
                        <GettingStarted
                          product={product}
                          caseCount={facets.total}
                          ranCount={facets.ran}
                          canEdit={canEdit}
                          canRun={canRunProduct}
                          canManage={canManage}
                          busy={busy || running || batchLive}
                          onRecord={() => setRecording({})}
                          onWrite={() => {
                            setDraft(emptyPrompt("/"));
                            setSourceEnglish("");
                            setSelection({ kind: "new-case" });
                            setTab("case");
                            setRun(null);
                          }}
                          onRunAll={() => void startBatch({ filtered: false })}
                          fallback={fallback}
                        />
                      )
                    : undefined
                }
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
            canEdit={canEdit}
            onStepFixed={() => {
              // The open case's form shows the new target.
              if (selectedCaseId) {
                void fetchCaseDetail(selectedCaseId)
                  .then((detail) => {
                    setSelectedCase(detail);
                    setDraft(copyPrompt(detail.prompt));
                    setSourceEnglish(detail.sourceEnglish);
                  })
                  .catch(() => undefined);
              }
            }}
            onRunAgain={
              canRun && run?.caseId
                ? () => {
                    setErrorsOpen(false);
                    void runCase({ id: run.caseId as string });
                  }
                : undefined
            }
            onRerecord={
              canEdit && canRunProduct && run?.caseId
                ? (stepId) => void rerecordCase(run.caseId as string, stepId)
                : undefined
            }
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
