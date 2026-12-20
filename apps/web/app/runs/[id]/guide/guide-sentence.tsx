"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { guideSentenceHtml } from "@witnessai/schema";

const link = "text-xs text-zinc-500 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-800";

/**
 * A step's sentence, which members can rewrite. The new wording is saved on the case by step id,
 * so later runs' guides use it too. **Bold** works as in the generated sentences.
 */
export function GuideSentence({
  caseId,
  stepId,
  text,
  edited,
  canEdit,
}: {
  caseId: string | null;
  stepId: string;
  text: string;
  edited: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: string | null) {
    if (!caseId) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/cases/${caseId}/guide-text`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stepId, text: next }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not save");
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="mb-3 print:hidden">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          maxLength={500}
          autoFocus
          aria-label="Sentence for this step"
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void save(draft);
            }
            if (event.key === "Escape") setEditing(false);
          }}
          className="w-full rounded-md border border-zinc-300 px-2 py-1.5 text-lg outline-none focus:border-zinc-500"
        />
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <button type="button" disabled={saving} onClick={() => void save(draft)} className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs text-white disabled:opacity-50">
            {saving ? "Saving…" : "Save"}
          </button>
          <button type="button" onClick={() => setEditing(false)} className={link}>
            Cancel
          </button>
          {edited ? (
            <button type="button" disabled={saving} onClick={() => void save(null)} className={link}>
              Reset to the original
            </button>
          ) : null}
          <span className="text-xs text-zinc-400">Wrap words in **double stars** for bold. Saved for this case's later guides too.</span>
          {error ? <span className="text-xs text-red-600">{error}</span> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="group mb-3 flex items-baseline gap-3">
      <p className="text-lg [&_strong]:font-semibold" dangerouslySetInnerHTML={{ __html: guideSentenceHtml(text) }} />
      {canEdit && caseId ? (
        <button
          type="button"
          onClick={() => {
            setDraft(text);
            setEditing(true);
          }}
          className={`${link} shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100 print:hidden`}
        >
          {edited ? "Edit (rewritten)" : "Edit"}
        </button>
      ) : null}
    </div>
  );
}
