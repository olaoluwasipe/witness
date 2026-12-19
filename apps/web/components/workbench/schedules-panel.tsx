"use client";

import { useCallback, useEffect, useState } from "react";
import type { Product } from "./types";
import { useExclusiveOpen } from "@/components/use-exclusive-open";

type ScheduleResult = { id: string; status: string; createdAt: string; finishedAt: string | null };
type Schedule = {
  id: string;
  name: string;
  intervalMinutes: number;
  folder: string | null;
  baseUrl: string | null;
  retries: number;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  results: ScheduleResult[];
};

const INTERVALS = [
  { minutes: 5, label: "Every 5 minutes" },
  { minutes: 15, label: "Every 15 minutes" },
  { minutes: 60, label: "Every hour" },
  { minutes: 6 * 60, label: "Every 6 hours" },
  { minutes: 24 * 60, label: "Every day" },
];

function intervalLabel(minutes: number) {
  return INTERVALS.find((item) => item.minutes === minutes)?.label ?? `Every ${minutes} min`;
}

function ago(iso: string | null) {
  if (!iso) {
    return "never";
  }
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86_400)} d ago`;
}

function resultTone(status: string) {
  if (status === "passed") return "bg-emerald-400";
  if (status === "failed") return "bg-red-400";
  if (status === "queued" || status === "running") return "bg-sky-400 animate-pulse";
  return "bg-zinc-600";
}

/** Health of the newest finished check: what the header dot shows. */
function health(schedules: Schedule[]) {
  const latest = schedules
    .filter((item) => item.enabled)
    .map((item) => item.results.find((result) => result.status === "passed" || result.status === "failed"))
    .filter(Boolean);
  if (latest.some((result) => result!.status === "failed")) return "failing";
  if (latest.length > 0) return "passing";
  return schedules.some((item) => item.enabled) ? "waiting" : "off";
}

/**
 * Scheduled checks: run the product's cases (or one folder) every N minutes, optionally against
 * another origin such as production. Everyone sees results; admins add, pause, and remove.
 */
export function SchedulesPanel({
  product,
  folders,
  canManage,
  onError,
}: {
  product: Product;
  folders: string[];
  canManage: boolean;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useExclusiveOpen("topbar");
  const [schedules, setSchedules] = useState<Schedule[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("Production check");
  const [intervalMinutes, setIntervalMinutes] = useState(15);
  const [folder, setFolder] = useState("");
  const [baseUrl, setBaseUrl] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/api/targets/${product.id}/schedules`, { cache: "no-store" });
    if (response.ok) {
      const data = (await response.json()) as { schedules: Schedule[] };
      setSchedules(data.schedules);
    }
  }, [product.id]);

  useEffect(() => {
    setSchedules(null);
    void load();
  }, [load]);

  // Refresh while open, and more often while a check is running.
  useEffect(() => {
    const live = schedules?.some((item) => item.results[0] && ["queued", "running"].includes(item.results[0].status));
    if (!open && !live) {
      return;
    }
    const timer = window.setInterval(() => void load(), live ? 4000 : 20_000);
    return () => window.clearInterval(timer);
  }, [open, schedules, load]);

  async function send(url: string, method: string, body?: unknown) {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save the schedule");
      }
      await load();
      return true;
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save the schedule");
      return false;
    } finally {
      setSaving(false);
    }
  }

  const state = schedules ? health(schedules) : "off";
  const dot =
    state === "failing" ? "bg-red-400" : state === "passing" ? "bg-emerald-400" : state === "waiting" ? "bg-sky-400" : "bg-zinc-600";

  if (!canManage && schedules && schedules.length === 0) {
    return null;
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        title={schedules?.length ? `Scheduled checks: ${state}` : "Scheduled checks"}
        className="flex items-center gap-1.5 rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100"
      >
        <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
        Schedules
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 whitespace-normal w-[26rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl">
          <p className="text-[11px] leading-snug text-zinc-400">
            Runs cases on a timer, with video, retries, and Slack alerts when a check starts failing or recovers.
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {(schedules ?? []).map((schedule) => (
              <li key={schedule.id} className="rounded-md border border-zinc-800 bg-zinc-950 p-2">
                <div className="flex items-center gap-2">
                  <span className={`truncate text-xs font-medium ${schedule.enabled ? "text-zinc-100" : "text-zinc-500"}`}>
                    {schedule.name}
                  </span>
                  {!schedule.enabled ? <span className="text-[10px] text-zinc-500">paused</span> : null}
                  <span className="ml-auto flex gap-0.5" aria-label="Last results, newest on the right">
                    {[...schedule.results].reverse().map((result) => (
                      <span key={result.id} title={`${result.status}, ${ago(result.createdAt)}`} className={`h-3 w-1.5 rounded-sm ${resultTone(result.status)}`} />
                    ))}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {intervalLabel(schedule.intervalMinutes)} · {schedule.folder ? `folder ${schedule.folder}` : "all cases"} ·{" "}
                  <span className="font-mono">{schedule.baseUrl ?? product.baseUrl}</span>
                </p>
                <p className="text-[11px] text-zinc-500">
                  Last check {ago(schedule.lastRunAt)}
                  {schedule.enabled ? ` · next ${new Date(schedule.nextRunAt) <= new Date() ? "soon" : new Date(schedule.nextRunAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                </p>
                {canManage ? (
                  <div className="mt-1.5 flex gap-2 text-[11px]">
                    <button type="button" disabled={saving || !schedule.enabled} onClick={() => void send(`/api/schedules/${schedule.id}`, "PATCH", { runNow: true })} className="text-zinc-300 hover:text-white disabled:opacity-40">
                      Run now
                    </button>
                    <button type="button" disabled={saving} onClick={() => void send(`/api/schedules/${schedule.id}`, "PATCH", { enabled: !schedule.enabled })} className="text-zinc-300 hover:text-white disabled:opacity-40">
                      {schedule.enabled ? "Pause" : "Resume"}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        if (window.confirm(`Remove “${schedule.name}”? Its past results stay.`)) {
                          void send(`/api/schedules/${schedule.id}`, "DELETE");
                        }
                      }}
                      className="ml-auto text-zinc-500 hover:text-red-300 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
            {schedules && schedules.length === 0 && !adding ? (
              <li className="text-[11px] text-zinc-500">No schedules yet.</li>
            ) : null}
          </ul>
          {canManage && !adding ? (
            <button type="button" onClick={() => setAdding(true)} className="mt-3 text-xs text-zinc-300 hover:text-white">
              + Add schedule
            </button>
          ) : null}
          {canManage && adding ? (
            <form
              className="mt-3 flex flex-col gap-2 border-t border-zinc-800 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                void send(`/api/targets/${product.id}/schedules`, "POST", {
                  name,
                  intervalMinutes,
                  folder: folder || null,
                  baseUrl: baseUrl.trim() || null,
                }).then((ok) => {
                  if (ok) {
                    setAdding(false);
                    setFolder("");
                    setBaseUrl("");
                  }
                });
              }}
            >
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Name" className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500" />
              <div className="flex gap-2">
                <select value={intervalMinutes} onChange={(event) => setIntervalMinutes(Number(event.target.value))} className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100">
                  {INTERVALS.map((item) => (
                    <option key={item.minutes} value={item.minutes}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <select value={folder} onChange={(event) => setFolder(event.target.value)} className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100">
                  <option value="">All cases (first 100)</option>
                  {folders.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <input
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder={`Base URL (default ${product.baseUrl})`}
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
              <div className="flex gap-2">
                <button type="submit" disabled={saving || !name.trim()} className="rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-950 disabled:opacity-40">
                  Add
                </button>
                <button type="button" onClick={() => setAdding(false)} className="rounded-md px-2 py-1 text-xs text-zinc-400 hover:text-white">
                  Cancel
                </button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
