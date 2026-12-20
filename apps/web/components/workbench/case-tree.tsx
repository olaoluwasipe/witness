"use client";

import { useRef, useState, type DragEvent } from "react";
import { ALL_GROUP, UNGROUPED_GROUP, type ScopeKey, type useCaseList } from "./use-case-list";
import type { Batch, CaseFacets, ProductCase, Run, Selection } from "./types";
import { FolderHeader, ExplorerCase } from "./explorer";
import { CASE_MIME, FOLDER_MIME } from "./helpers";

type FolderGroups = ReturnType<typeof useCaseList>["folderGroups"];

/**
 * A product's cases by folder, with their recent runs and steps. Cases drag between folders and
 * folders drag to reorder; the workbench saves the moves.
 */
export function CaseTree({
  facets,
  listError,
  filtered,
  folderGroups,
  collapsedFolders,
  expandedCaseIds,
  selection,
  run,
  batch,
  busy,
  canEdit,
  runBlocked,
  searching,
  loadGroup,
  onRetry,
  onToggleFolder,
  onToggleRuns,
  onSelectCase,
  onSelectRun,
  onSelectStep,
  onDuplicate,
  onRunGroup,
  onMoveCase,
  onReorderFolder,
}: {
  facets: CaseFacets | null;
  listError: string | null;
  /** Persona, severity, or category filters are on. */
  filtered: boolean;
  folderGroups: FolderGroups;
  collapsedFolders: Set<string>;
  expandedCaseIds: Set<string>;
  selection: Selection | null;
  run: Run | null;
  batch: Batch | null;
  busy: boolean;
  canEdit: boolean;
  /** Busy, a run going, or not allowed to run. */
  runBlocked: boolean;
  searching: boolean;
  loadGroup: (key: ScopeKey, more: boolean) => unknown;
  onRetry: () => void;
  onToggleFolder: (name: string) => void;
  onToggleRuns: (caseId: string) => void;
  onSelectCase: (caseId: string) => void;
  onSelectRun: (caseId: string, runId: string) => void;
  onSelectStep: (caseId: string, runId: string, stepId: string) => void;
  onDuplicate?: (testCase: ProductCase) => void;
  onRunGroup: (key: ScopeKey) => void;
  onMoveCase: (caseId: string, folder: string | null) => void;
  onReorderFolder: (from: string, to: string) => void;
}) {
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState<
    { kind: "case"; id: string } | { kind: "folder"; name: string } | null
  >(null);
  const draggingRef = useRef<typeof dragging>(null);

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
      onMoveCase(current.id, folder);
      return;
    }
    if (key !== "ungrouped" && folder) {
      onReorderFolder(current.name, folder);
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
        onToggleRuns={() => onToggleRuns(testCase.id)}
        onSelectCase={() => onSelectCase(testCase.id)}
        onDuplicate={onDuplicate ? () => onDuplicate(testCase) : undefined}
        onSelectRun={(runId) => onSelectRun(testCase.id, runId)}
        onSelectStep={(runId, stepId) => onSelectStep(testCase.id, runId, stepId)}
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

  return (
    <div className="min-h-0 flex-1 overflow-auto py-1">
      {listError ? (
        <p className="px-3 py-2 text-xs text-red-300" role="alert">
          {listError}{" "}
          <button type="button" className="underline" onClick={onRetry}>
            Retry
          </button>
        </p>
      ) : null}
      {!facets ? (
        listError ? null : <p className="px-3 py-2 text-xs text-zinc-500">Loading…</p>
      ) : facets.total === 0 ? (
        <p className="px-3 py-2 text-xs text-zinc-500">
          No cases yet. Paste English, add a case, or upload a CSV.
        </p>
      ) : facets.matching === 0 ? (
        <p className="px-3 py-2 text-xs text-zinc-500">
          {filtered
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
                  runDisabled={runBlocked || searching || folder.count === 0}
                  onToggle={() => onToggleFolder(folder.name)}
                  onRun={() => onRunGroup(key)}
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
                  runBlocked || searching || folderGroups.ungrouped.count === 0
                }
                onToggle={() => onToggleFolder(UNGROUPED_GROUP)}
                onRun={() => onRunGroup(UNGROUPED_GROUP)}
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
  );
}
