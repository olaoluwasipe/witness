"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type WheelEvent } from "react";
import {
  recordedStepLabel,
  shouldReplaceLast,
  type CasePrompt,
  type CasePromptActionStep,
  type RecordCommand,
  type RecordEvent,
} from "@witnessai/schema";
import { ensureStepIds } from "@/components/case-form";
import type { Product } from "./types";

type Item = { step: CasePromptActionStep; note?: string };
type Phase = "setup" | "starting" | "live" | "ended";

const SPECIAL_KEYS = new Set(["Enter", "Tab", "Backspace", "Escape", "ArrowDown", "ArrowUp"]);

/** Fold new events into the recorded steps, as the worker described them. */
function applyEvents(items: Item[], events: RecordEvent[]) {
  const next = [...items];
  for (const event of events) {
    if (event.kind === "step") {
      next.push({ step: event.step, note: event.note });
    } else if (event.kind === "replace") {
      const last = next[next.length - 1];
      if (last && shouldReplaceLast(last.step, event.step)) {
        next[next.length - 1] = { ...last, step: event.step };
      } else {
        next.push({ step: event.step });
      }
    }
  }
  return next;
}

/**
 * Record a case by clicking through the product in a browser the worker drives: clicks, typing,
 * dropdowns, and "check this text" become case steps, saved as a normal case.
 */
export function Recorder({
  product,
  folders,
  onClose,
  onSave,
}: {
  product: Product;
  folders: string[];
  onClose: () => void;
  onSave: (prompt: CasePrompt) => Promise<void>;
}) {
  const [phase, setPhase] = useState<Phase>("setup");
  const [route, setRoute] = useState("/");
  const [persona, setPersona] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [frame, setFrame] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const [mode, setMode] = useState<"click" | "check">("click");
  const [options, setOptions] = useState<{ target: string; options: string[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [folder, setFolder] = useState("");
  const [saving, setSaving] = useState(false);
  const [gotoRoute, setGotoRoute] = useState("");

  const nextEvent = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const typed = useRef("");
  const typeTimer = useRef<number | null>(null);
  const scrollDy = useRef(0);
  const scrollTimer = useRef<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const live = phase === "live" || phase === "starting";

  /** Commands go one at a time, in order. */
  const send = useCallback(
    (command: RecordCommand) => {
      if (!sessionId) {
        return;
      }
      queue.current = queue.current.then(() =>
        fetch(`/api/recordings/${sessionId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(command),
        }).catch(() => undefined),
      );
    },
    [sessionId],
  );

  const flushTyping = useCallback(() => {
    if (typeTimer.current) {
      window.clearTimeout(typeTimer.current);
      typeTimer.current = null;
    }
    if (typed.current) {
      send({ type: "type", text: typed.current });
      typed.current = "";
    }
  }, [send]);

  async function start() {
    setPhase("starting");
    setMessage(null);
    try {
      const response = await fetch(`/api/targets/${product.id}/recordings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ route: route.trim() || "/", persona: persona || undefined }),
      });
      const data = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !data.id) {
        throw new Error(data.error ?? "Could not start recording");
      }
      nextEvent.current = 0;
      setItems([]);
      setSessionId(data.id);
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : "Could not start recording");
      setPhase("setup");
    }
  }

  // Frames.
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    const source = new EventSource(`/api/recordings/${sessionId}/frames`);
    source.addEventListener("frame", (event) => {
      const data = (event as MessageEvent<string>).data;
      if (data) {
        setFrame(`data:image/jpeg;base64,${data}`);
      }
    });
    source.addEventListener("end", () => source.close());
    return () => source.close();
  }, [sessionId]);

  // Recorded events.
  useEffect(() => {
    if (!sessionId || phase === "ended") {
      return;
    }
    let cancelled = false;
    async function poll() {
      const response = await fetch(`/api/recordings/${sessionId}?after=${nextEvent.current}`, { cache: "no-store" });
      if (!response.ok || cancelled) {
        return;
      }
      const data = (await response.json()) as { events: RecordEvent[]; next: number; ended: boolean };
      nextEvent.current = data.next;
      if (data.events.length > 0) {
        setItems((current) => applyEvents(current, data.events));
      }
      for (const event of data.events) {
        if (event.kind === "options") {
          setOptions({ target: event.target, options: event.options });
        } else if (event.kind === "error") {
          setMessage(event.message);
        } else if (event.kind === "status") {
          if (event.url) setUrl(event.url);
          if (event.status === "ready") setPhase("live");
          if (event.status === "ended") {
            setPhase("ended");
            if (event.message) setMessage(event.message);
          }
        }
      }
      if (data.ended) {
        setPhase("ended");
      }
    }
    const timer = window.setInterval(() => void poll(), 700);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionId, phase]);

  // Close the browser when the dialog goes away.
  useEffect(() => {
    return () => {
      if (sessionId) {
        void fetch(`/api/recordings/${sessionId}`, { method: "DELETE" }).catch(() => undefined);
      }
    };
  }, [sessionId]);

  function pointAt(event: MouseEvent<HTMLImageElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
  }

  function onFrameClick(event: MouseEvent<HTMLImageElement>) {
    if (phase !== "live") {
      return;
    }
    flushTyping();
    setMessage(null);
    setOptions(null);
    frameRef.current?.focus();
    send({ type: mode, ...pointAt(event) });
    if (mode === "check") {
      setMode("click");
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (phase !== "live" || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (SPECIAL_KEYS.has(event.key)) {
      event.preventDefault();
      flushTyping();
      send({ type: "press", key: event.key as "Enter" });
      return;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      typed.current += event.key;
      if (typeTimer.current) window.clearTimeout(typeTimer.current);
      typeTimer.current = window.setTimeout(flushTyping, 300);
    }
  }

  function onWheel(event: WheelEvent<HTMLDivElement>) {
    if (phase !== "live") {
      return;
    }
    scrollDy.current += event.deltaY;
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => {
      const dy = Math.max(-5000, Math.min(5000, Math.round(scrollDy.current)));
      scrollDy.current = 0;
      if (dy) send({ type: "scroll", dy });
    }, 150);
  }

  async function save() {
    flushTyping();
    setSaving(true);
    setMessage(null);
    try {
      const steps = items.map((item) => item.step);
      const firstRoute = steps.find((step) => step.intent === "navigate")?.route ?? (route.trim() || "/");
      const prompt = ensureStepIds({
        version: "1",
        where: { route: firstRoute },
        when: { persona, timing: "", fixtures: [], ...(folder.trim() ? { folder: folder.trim() } : {}) },
        what: { title: title.trim(), steps, expects: [{ kind: "no_js_errors" }] },
      });
      await onSave(prompt);
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : "Could not save the case");
      setSaving(false);
    }
  }

  const canSave = title.trim().length > 0 && items.some((item) => item.step.intent !== "navigate") && !saving;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-label="Record a case">
      <div className="flex h-full max-h-[56rem] w-full max-w-[90rem] flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex items-center gap-3 border-b border-zinc-800 px-4 py-2">
          <span className="text-sm font-medium text-zinc-100">Record a case</span>
          {live || phase === "ended" ? (
            <span className={`text-[11px] ${phase === "live" ? "text-red-300" : "text-zinc-500"}`}>
              {phase === "live" ? "● Recording" : phase === "starting" ? "Opening browser…" : "Browser closed"}
            </span>
          ) : null}
          {url ? <span className="truncate font-mono text-[11px] text-zinc-500">{url}</span> : null}
          <button type="button" onClick={onClose} className="ml-auto rounded-md px-2 py-1 text-xs text-zinc-400 hover:text-white">
            Close
          </button>
        </div>

        {phase === "setup" ? (
          <form
            className="m-auto flex w-[26rem] flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <p className="text-xs leading-relaxed text-zinc-400">
              Witness opens {product.name} in a browser. Click and type in the page as you would; each action becomes a
              step. Use <span className="text-zinc-200">Check text</span> to add what should be shown.
            </p>
            <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
              Start page
              <input
                value={route}
                onChange={(event) => setRoute(event.target.value)}
                className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
              Signed in as
              <select
                value={persona}
                onChange={(event) => setPersona(event.target.value)}
                className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100"
              >
                <option value="">Anonymous visitor</option>
                {(product.loginRecipe?.personas ?? []).map(({ name }) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {message ? <p className="text-[11px] text-red-300">{message}</p> : null}
            <button type="submit" className="self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950">
              Start recording
            </button>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col border-r border-zinc-800">
              <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setMode("click")}
                  className={`rounded-md px-2 py-1 text-[11px] ${mode === "click" ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-100"}`}
                >
                  Click and type
                </button>
                <button
                  type="button"
                  onClick={() => setMode("check")}
                  title="Click text on the page to check it is shown"
                  className={`rounded-md px-2 py-1 text-[11px] ${mode === "check" ? "bg-amber-500/20 text-amber-200" : "text-zinc-400 hover:text-zinc-100"}`}
                >
                  Check text
                </button>
                <form
                  className="ml-auto flex items-center gap-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (gotoRoute.trim()) {
                      flushTyping();
                      send({ type: "goto", route: gotoRoute.trim() });
                      setGotoRoute("");
                    }
                  }}
                >
                  <input
                    value={gotoRoute}
                    onChange={(event) => setGotoRoute(event.target.value)}
                    placeholder="Go to /path"
                    disabled={phase !== "live"}
                    className="w-40 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100 outline-none focus:border-zinc-500"
                  />
                </form>
              </div>
              <div
                ref={frameRef}
                tabIndex={0}
                onKeyDown={onKeyDown}
                onWheel={onWheel}
                onPaste={(event) => {
                  const text = event.clipboardData.getData("text");
                  if (phase === "live" && text) {
                    event.preventDefault();
                    flushTyping();
                    send({ type: "type", text: text.slice(0, 500) });
                  }
                }}
                className="relative min-h-0 flex-1 overflow-auto bg-black outline-none focus:ring-1 focus:ring-inset focus:ring-zinc-600"
              >
                {frame ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={frame}
                    alt="Recording browser"
                    draggable={false}
                    onClick={onFrameClick}
                    className={`block w-full select-none ${mode === "check" ? "cursor-help" : "cursor-pointer"}`}
                  />
                ) : (
                  <p className="p-6 text-xs text-zinc-500">{phase === "ended" ? "The browser has closed." : "Opening the browser…"}</p>
                )}
                {options ? (
                  <div className="absolute left-1/2 top-6 w-72 -translate-x-1/2 rounded-md border border-zinc-700 bg-zinc-900 p-2 shadow-xl">
                    <p className="px-1 pb-1 text-[11px] text-zinc-400">Choose in {options.target}</p>
                    <div className="max-h-64 overflow-auto">
                      {options.options.map((option, index) => (
                        <button
                          key={`${option}-${index}`}
                          type="button"
                          onClick={() => {
                            send({ type: "choose", value: option });
                            setOptions(null);
                            frameRef.current?.focus();
                          }}
                          className="block w-full truncate rounded px-2 py-1 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                        >
                          {option || "(empty)"}
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => setOptions(null)} className="mt-1 px-1 text-[11px] text-zinc-500 hover:text-zinc-200">
                      Cancel
                    </button>
                  </div>
                ) : null}
              </div>
              <p className="border-t border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-500">
                Click the page, then type. Enter submits, Tab moves on, scroll with the wheel.
              </p>
            </div>

            <aside className="flex w-80 shrink-0 flex-col">
              <div className="flex flex-col gap-2 border-b border-zinc-800 p-3">
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Case title"
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                />
                <input
                  value={folder}
                  onChange={(event) => setFolder(event.target.value)}
                  placeholder="Folder (optional)"
                  list="recorder-folders"
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                />
                <datalist id="recorder-folders">
                  {folders.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </div>
              <ol className="min-h-0 flex-1 overflow-auto p-3">
                {items.map((item, index) => (
                  <li key={index} className="group flex items-start gap-2 py-1 text-xs">
                    <span className="w-5 shrink-0 text-right text-zinc-600">{index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="break-words text-zinc-200">{recordedStepLabel(item.step)}</span>
                      {item.note ? <span className="block text-[11px] text-amber-300">{item.note}</span> : null}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove step ${index + 1}`}
                      onClick={() => setItems((current) => current.filter((_, at) => at !== index))}
                      className="text-zinc-600 opacity-0 hover:text-red-300 group-hover:opacity-100"
                    >
                      ✕
                    </button>
                  </li>
                ))}
                {items.length === 0 ? <li className="text-[11px] text-zinc-500">Steps appear here as you click.</li> : null}
              </ol>
              <div className="border-t border-zinc-800 p-3">
                {message ? <p className="mb-2 text-[11px] text-amber-300">{message}</p> : null}
                <button
                  type="button"
                  disabled={!canSave}
                  onClick={() => void save()}
                  className="w-full rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 disabled:opacity-40"
                >
                  {saving ? "Saving…" : "Save case"}
                </button>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
