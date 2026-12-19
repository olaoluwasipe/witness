"use client";

import { useEffect, useRef, type DragEvent, type ReactNode } from "react";
import type { ProductCase, Run, Selection, Batch } from "./types";
import {
  caseHealth,
  caseHealthText,
  latestRunStatus,
  runStatusDotClass,
  runStatusLabel,
  severityTone,
  shortId,
  statusTone,
  stepKind,
  stepLabel,
  stepMeta,
} from "./helpers";
import { useExclusiveOpen } from "@/components/use-exclusive-open";

export function RunStatusDot({ status, detail }: { status: string | null; detail?: string }) {
  const label = detail ? `${runStatusLabel(status)} · ${detail}` : runStatusLabel(status);
  return (
    <span
      role="img"
      title={label}
      aria-label={label}
      className={`mt-px size-2 shrink-0 rounded-full ${runStatusDotClass(status)}`}
    />
  );
}

export function DuplicateIcon() {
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

export const explorerActionClass =
  "block w-full px-3 py-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40";

export function CaseExplorerActions({
  canDeleteAll,
  deleteDisabled,
  sampleDisabled,
  onAdd,
  onRecord,
  onUpload,
  onSample,
  onDeleteAll,
  onDeleteProduct,
  exportHref,
}: {
  canDeleteAll: boolean;
  deleteDisabled: boolean;
  sampleDisabled: boolean;
  onAdd: () => void;
  /** Only when the product can run (recording drives a browser). */
  onRecord?: () => void;
  onUpload: () => void;
  onSample: () => void;
  onDeleteAll: () => void;
  /** Admins only; omitted for everyone else. */
  onDeleteProduct?: () => void;
  /** Download every case as a Playwright test file; omitted when there are none. */
  exportHref?: string;
}) {
  const [open, setOpen] = useExclusiveOpen("topbar");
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
          {onRecord ? (
            <button type="button" role="menuitem" className={explorerActionClass} onClick={() => pick(onRecord)}>
              Record by clicking
            </button>
          ) : null}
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
          {exportHref ? (
            <a
              role="menuitem"
              href={exportHref}
              download
              title="Every case as one Playwright test file you can run with npx playwright test"
              className={`${explorerActionClass} block`}
              onClick={() => setOpen(false)}
            >
              Export to Playwright
            </a>
          ) : null}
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

export function FolderHeader({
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

export function ExplorerCase({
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
            leading={
              <RunStatusDot status={latestRunStatus(testCase, run, batch)} detail={caseHealthText(caseHealth(testCase))} />
            }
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
                label={
                  (summary.attempt ?? 1) > 1
                    ? `run ${shortId(summary.id)} · retry ${(summary.attempt ?? 1) - 1}`
                    : `run ${shortId(summary.id)}`
                }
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

export function TreeButton({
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

export function caseRowMeta(testCase: ProductCase) {
  const severity = testCase.severity;
  const category = testCase.category?.trim();
  const flaky = caseHealth(testCase).flaky;
  if (!severity && !category && !flaky) {
    return undefined;
  }
  return (
    <span className="flex max-w-[13rem] items-center gap-1">
      {flaky ? (
        <span
          title="Passed only after an automatic retry in a recent suite run"
          className="rounded-sm border border-amber-800/70 px-1 text-[10px] leading-4 text-amber-300"
        >
          flaky
        </span>
      ) : null}
      {severity ? <span className={severityTone(severity)}>{severity}</span> : null}
      {severity && category ? <span className="text-zinc-700">·</span> : null}
      {category ? <span className="truncate text-zinc-500">{category}</span> : null}
    </span>
  );
}
