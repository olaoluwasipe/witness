"use client";

import { useEffect, useRef, useState } from "react";
import type { CasePrompt } from "@witnessai/schema";
import { emptyPrompt } from "@/components/case-form";
import { useBatchSync, useRunPolling } from "./use-run-polling";
import { useCaseList, type ScopeKey } from "./use-case-list";
import { useProductData } from "./use-product-data";
import { forgetProduct, rememberProduct } from "@/lib/recents";
import type { CaseDetail, ProductCase, Selection, EditorTab } from "./types";
import { postCases, patchCase } from "./api";
import { CaseExplorerActions } from "./explorer";
import { CasePane, EditorTabButton } from "./case-pane";
import { BrowserPane, VideoPane, ErrorDrawer } from "./run-view";
import { ShareMenu } from "./share-menu";
import { WorkbenchHeader } from "./workbench-header";
import { CaseFilters } from "./case-filters";
import { CaseTree } from "./case-tree";
import { Recorder, type RecordBase } from "./recorder";
import { GettingStarted, setupPending } from "./getting-started";
import { LIVE_RUN_STATUSES, TERMINAL_RUN_STATUSES, screenshotFor, isCsvFile, runErrorCounts, caseFolderName, moveFolderName, batchTally, copyPrompt, nextCopyTitle, duplicatePrompt } from "./helpers";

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
  const runBlocked = busy || running || batchLive || !canRun;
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
      <WorkbenchHeader
        product={product}
        setProduct={setProduct}
        selectedCase={selectedCase}
        run={run}
        tally={tally}
        batchStopped={Boolean(batch?.stopped)}
        folders={facets?.folders.map((folder) => folder.name) ?? []}
        testFiles={testFiles}
        setTestFiles={setTestFiles}
        busy={busy}
        running={running}
        batchLive={batchLive}
        canEdit={canEdit}
        canManage={canManage}
        canRun={canRun}
        clerk={clerk}
        setError={setError}
        onDelete={() => selectedCase && void deleteCase(selectedCase)}
        onStop={() => void stopRun()}
        onRerecord={() => selectedCase && void rerecordCase(selectedCase.id, null)}
        onRun={() => selectedCase && void runCase(selectedCase)}
      />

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
            <CaseFilters
              key={`filters:${productId}`}
              facets={facets}
              caseQuery={caseQuery}
              setCaseQuery={setCaseQuery}
              personaFilter={personaFilter}
              setPersonaFilter={setPersonaFilter}
              severityFilter={severityFilter}
              setSeverityFilter={setSeverityFilter}
              categoryFilter={categoryFilter}
              setCategoryFilter={setCategoryFilter}
              personaOptions={personaOptions}
              categoryOptions={categoryOptions}
              searching={searching}
              runBlocked={runBlocked}
              onRunAll={() => void startBatch({ filtered: false })}
              onRunVisible={() => void startBatch({ filtered: true })}
              onRunUntested={() => void startBatch({ filtered: false, untested: true })}
            />
          ) : null}
          <CaseTree
            key={`tree:${productId}`}
            facets={product ? facets : null}
            listError={listError}
            filtered={Boolean(personaFilter || severityFilter || categoryFilter)}
            folderGroups={folderGroups}
            collapsedFolders={collapsedFolders}
            expandedCaseIds={expandedCaseIds}
            selection={selection}
            run={run}
            batch={batch}
            busy={busy}
            canEdit={canEdit}
            runBlocked={runBlocked}
            searching={searching}
            loadGroup={loadGroup}
            onRetry={() => void reloadCases()}
            onToggleFolder={toggleFolderCollapsed}
            onToggleRuns={toggleCaseExpanded}
            onSelectCase={(caseId) => {
              setSelection({ kind: "case", caseId });
              setTab("case");
              setRun(null);
            }}
            onSelectRun={(caseId, runId) => {
              setSelection({ kind: "run", caseId, runId });
              setTab("browser");
            }}
            onSelectStep={(caseId, runId, stepId) => {
              setSelection({ kind: "step", caseId, runId, stepId });
              setTab("browser");
            }}
            onDuplicate={canEdit ? (testCase) => void duplicateCase(testCase) : undefined}
            onRunGroup={(key) => void startBatch({ key, filtered: true })}
            onMoveCase={(caseId, folder) => void moveCaseToFolder(caseId, folder)}
            onReorderFolder={reorderFolder}
          />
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
              <VideoPane videoUrl={video?.url ?? null} running={running} filesRemoved={Boolean(run?.filesRemovedAt)} />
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
