"use client";

import { useEffect, useRef, useState } from "react";
import { useExclusiveOpen } from "@/components/use-exclusive-open";

export function FilesPanel({
  productId,
  files,
  busy,
  onChange,
  onError,
}: {
  productId: string;
  files: string[];
  busy: boolean;
  onChange: (files: string[]) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useExclusiveOpen("settings");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [productId]);

  async function upload(file: File) {
    setSaving(true);
    onError(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/targets/${productId}/files`, {
        method: "POST",
        body,
      });
      const data = (await response.json()) as { name?: string; error?: string };
      if (!response.ok || !data.name) {
        throw new Error(data.error ?? "Could not upload file");
      }
      onChange(uniqueNames([...files, data.name]));
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not upload file");
    } finally {
      setSaving(false);
    }
  }

  async function remove(name: string) {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${productId}/files/${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not delete file");
      }
      onChange(files.filter((item) => item !== name));
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not delete file");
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
        Files
        <span className={`setting-value ml-2 ${files.length ? "text-emerald-400" : "text-zinc-600"}`}>
          {files.length ? String(files.length) : "none"}
        </span>
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 whitespace-normal w-[22rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
            Test files
          </p>
          <p className="mt-1 text-[11px] leading-4 text-zinc-500">
            Upload a file, then pick its name on a <span className="font-mono">set</span> step with
            kind <span className="font-mono">file</span>.
          </p>
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void upload(file);
              }
              event.target.value = "";
            }}
          />
          <div className="mt-3 flex flex-col gap-1">
            {files.length === 0 ? (
              <p className="text-xs text-zinc-500">No files on this product yet.</p>
            ) : (
              files.map((name) => (
                <div key={name} className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 px-2 py-1.5">
                  <span className="min-w-0 truncate font-mono text-[11px] text-zinc-200">{name}</span>
                  <button
                    type="button"
                    disabled={saving}
                    className="shrink-0 text-[11px] text-zinc-500 hover:text-red-300 disabled:opacity-40"
                    onClick={() => void remove(name)}
                  >
                    Remove
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
              onClick={() => setOpen(false)}
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || busy}
              className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-900 disabled:opacity-40"
              onClick={() => inputRef.current?.click()}
            >
              {saving ? "Working…" : "Upload"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function uniqueNames(names: string[]) {
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}
