"use client";

import { useState, type ReactNode } from "react";
import { RunHistory } from "./run-history";
import { parseViewportCatalog, type CasePrompt } from "@witnessai/schema";
import { CaseForm, ensureStepIds } from "@/components/case-form";
import type { Product, Selection, CaseDetail } from "./types";

export function CasePane({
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
  emptyState,
  historyKey = "",
  selectedRunId = null,
  onOpenRun,
}: {
  selection: Selection | null;
  product: Product | null;
  testCase: CaseDetail | null;
  draft: CasePrompt;
  setDraft: (prompt: CasePrompt) => void;
  sourceEnglish: string;
  setSourceEnglish: (value: string) => void;
  busy: boolean;
  files: string[];
  folders: string[];
  readOnly?: boolean;
  onSaveCase: () => void;
  /** Replaces the empty state when nothing is selected (first-run setup). */
  emptyState?: (fallback: React.ReactNode) => React.ReactNode;
  /** For the run history: reloads it when this changes, marks the open run, opens one. */
  historyKey?: string;
  selectedRunId?: string | null;
  onOpenRun?: (runId: string) => void;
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
        {testCase && onOpenRun ? (
          <RunHistory caseId={testCase.id} refreshKey={historyKey} selectedRunId={selectedRunId} onOpenRun={onOpenRun} />
        ) : null}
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

  const fallback = (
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
  return <>{emptyState ? emptyState(fallback) : fallback}</>;
}

export function EditorTabButton({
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

export function EmptyState({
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
