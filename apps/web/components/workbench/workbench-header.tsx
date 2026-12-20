"use client";

import Link from "next/link";
import { FilesPanel } from "@/components/files-panel";
import { UserMenu } from "@/components/user-menu";
import type { CaseDetail, Product, Run } from "./types";
import { SchedulesPanel } from "./schedules-panel";
import { RunFilesSetting, CursorToggle, ViewportPanel, BaseUrlPanel, LoginPanel, SlackPanel, SettingsMenu } from "./product-settings";
import { statusTone } from "./helpers";

/** The workbench's top bar: where you are, the product's settings, and the open case's actions. */
export function WorkbenchHeader({
  product,
  setProduct,
  selectedCase,
  run,
  tally,
  batchStopped,
  folders,
  testFiles,
  setTestFiles,
  busy,
  running,
  batchLive,
  canEdit,
  canManage,
  canRun,
  clerk,
  setError,
  onDelete,
  onStop,
  onRerecord,
  onRun,
}: {
  product: Product | null;
  setProduct: (product: Product) => void;
  selectedCase: CaseDetail | null;
  run: Run | null;
  tally: { done: number; total: number; passed: number; failed: number } | null;
  batchStopped: boolean;
  folders: string[];
  testFiles: string[];
  setTestFiles: (files: string[]) => void;
  busy: boolean;
  running: boolean;
  batchLive: boolean;
  canEdit: boolean;
  canManage: boolean;
  canRun: boolean;
  clerk: boolean;
  setError: (message: string | null) => void;
  onDelete: () => void;
  onStop: () => void;
  onRerecord: () => void;
  onRun: () => void;
}) {
  return (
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
            {batchStopped ? " · stopped" : ""}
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
              folders={folders}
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
              {canManage ? (
                <RunFilesSetting
                  product={product}
                  busy={busy}
                  onSaved={(next) => setProduct(next)}
                  onError={setError}
                />
              ) : null}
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
            onClick={() => onDelete()}
            className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-red-300 disabled:opacity-40"
          >
            Delete
          </button>
        ) : null}
        {canRun && (running || batchLive) ? (
          <button
            type="button"
            onClick={() => onStop()}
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
              onClick={() => onRerecord()}
              className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
            >
              Re-record
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => onRun()}
            className="rounded-md bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-900 disabled:opacity-40"
          >
            {busy ? "Starting…" : "Run case"}
          </button>
          </>
        ) : null}
        <UserMenu clerk={clerk} />
      </div>
    </header>
  );
}
