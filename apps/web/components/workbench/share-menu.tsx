"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useExclusiveOpen } from "@/components/use-exclusive-open";

type Share = {
  id: string;
  createdAt: string;
  expiresAt: string;
  viewCount: number;
  createdBy: string | null;
};

const DAYS = [
  { value: 1, label: "1 day" },
  { value: 7, label: "7 days" },
  { value: 30, label: "30 days" },
] as const;

function shortDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

/** Create, copy, and revoke read-only links to a finished run. */
export function ShareMenu({ runId }: { runId: string }) {
  const [open, setOpen] = useExclusiveOpen("topbar");
  const [days, setDays] = useState<number>(7);
  const [shares, setShares] = useState<Share[]>([]);
  const [created, setCreated] = useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/runs/${runId}/shares`, { cache: "no-store" });
    const data = (await response.json().catch(() => ({}))) as { shares?: Share[]; error?: string };
    if (!response.ok) {
      throw new Error(data.error ?? "Could not load share links");
    }
    setShares(data.shares ?? []);
  }, [runId]);

  useEffect(() => {
    setShares([]);
    setCreated(null);
    setError(null);
    setOpen(false);
  }, [runId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : "Could not load share links"));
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
  }, [open, load]);

  async function create() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const response = await fetch(`/api/runs/${runId}/shares`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days }),
      });
      const data = (await response.json().catch(() => ({}))) as { id?: string; url?: string; error?: string };
      if (!response.ok || !data.url || !data.id) {
        throw new Error(data.error ?? "Could not create a link");
      }
      setCreated({ id: data.id, url: data.url });
      await navigator.clipboard?.writeText(data.url).then(
        () => setCopied(true),
        () => undefined,
      );
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create a link");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/runs/${runId}/shares/${id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Could not revoke the link");
      }
      if (created?.id === id) {
        setCreated(null);
      }
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not revoke the link");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
        className={`mr-1 rounded-md px-2 py-1 text-[11px] ${
          open ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-200"
        }`}
      >
        Share
        {shares.length > 0 ? <span className="ml-1.5 font-mono text-zinc-500">{shares.length}</span> : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Share this run"
          className="absolute right-0 z-30 mt-1 whitespace-normal w-80 rounded-md border border-zinc-800 bg-zinc-950 p-3 text-xs shadow-lg"
        >
          <p className="text-zinc-300">Read-only link to this run: video, steps, and screenshots. No sign-in needed.</p>
          <div className="mt-3 flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-zinc-500">
              Expires in
              <select
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
                className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-zinc-200"
              >
                {DAYS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void create()}
              className="ml-auto rounded-md bg-zinc-100 px-2.5 py-1 font-medium text-zinc-950 disabled:opacity-40"
            >
              Create link
            </button>
          </div>
          {created ? (
            <div className="mt-3 rounded border border-zinc-800 bg-zinc-900 p-2">
              <input
                readOnly
                value={created.url}
                aria-label="Share link"
                onFocus={(event) => event.target.select()}
                className="w-full bg-transparent font-mono text-[11px] text-zinc-200 outline-none"
              />
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-zinc-500">{copied ? "Copied. " : ""}Shown once; revoke it below if needed.</span>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.clipboard?.writeText(created.url).then(
                      () => setCopied(true),
                      () => undefined,
                    )
                  }
                  className="text-zinc-300 hover:text-zinc-50"
                >
                  Copy
                </button>
              </div>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="mt-2 text-red-300">
              {error}
            </p>
          ) : null}
          {shares.length > 0 ? (
            <div className="mt-3 border-t border-zinc-800 pt-2">
              <p className="mb-1 text-[11px] text-zinc-500">Active links</p>
              <ul className="space-y-1">
                {shares.map((share) => (
                  <li key={share.id} className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <span className="min-w-0 flex-1 truncate">
                      Until {shortDate(share.expiresAt)} · {share.viewCount}{" "}
                      {share.viewCount === 1 ? "view" : "views"}
                      {share.createdBy ? ` · ${share.createdBy}` : ""}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void revoke(share.id)}
                      className="text-zinc-500 hover:text-red-300 disabled:opacity-40"
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
