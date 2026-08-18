"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CasePrompt } from "@witnessai/schema";

const INTENTS = ["navigate", "click", "choose", "set", "submit", "wait", "assert"] as const;

export function emptyPrompt(route = "/"): CasePrompt {
  return {
    version: "1",
    where: { route },
    when: { persona: "", timing: "", fixtures: [] },
    what: {
      title: "",
      steps: [{ id: "s1", intent: "navigate", route }],
      expects: [{ kind: "no_js_errors" }],
    },
  };
}

export function ensureStepIds(prompt: CasePrompt): CasePrompt {
  const used = new Set(prompt.what.steps.map((step) => step.id).filter(Boolean));
  let changed = false;
  const steps = prompt.what.steps.map((step, index) => {
    if (step.id) {
      return step;
    }
    changed = true;
    let id = `s${index + 1}`;
    while (used.has(id)) {
      id = `s${index + 1}-${used.size}`;
    }
    used.add(id);
    return { ...step, id };
  });
  return changed ? { ...prompt, what: { ...prompt.what, steps } } : prompt;
}

function moveStep<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item === undefined) {
    return items;
  }
  next.splice(to, 0, item);
  return next;
}

export function CaseForm({
  prompt,
  onChange,
  onSubmit,
  submitLabel,
  busy,
  readOnly,
}: {
  prompt: CasePrompt;
  onChange?: (prompt: CasePrompt) => void;
  onSubmit?: () => void;
  submitLabel?: string;
  busy?: boolean;
  readOnly?: boolean;
}) {
  const disabled = Boolean(readOnly);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const visibleText = prompt.what.expects
    .filter((expect) => expect.kind === "visible_text")
    .flatMap((expect) => expect.texts)
    .join("\n");
  const [expectText, setExpectText] = useState(visibleText);
  const lastCanonical = useRef(visibleText);

  useEffect(() => {
    if (visibleText !== lastCanonical.current) {
      setExpectText(visibleText);
      lastCanonical.current = visibleText;
    }
  }, [visibleText]);

  function update(next: CasePrompt) {
    onChange?.(next);
  }

  function setExpectsFromText(text: string) {
    setExpectText(text);
    const texts = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    lastCanonical.current = texts.join("\n");
    const noJs = prompt.what.expects.some((expect) => expect.kind === "no_js_errors");
    const expects: CasePrompt["what"]["expects"] = [];
    if (texts.length > 0) {
      expects.push({ kind: "visible_text", texts });
    }
    if (noJs) {
      expects.push({ kind: "no_js_errors" });
    }
    update({ ...prompt, what: { ...prompt.what, expects } });
  }

  return (
    <form
      className="mx-auto flex w-full max-w-2xl flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit?.();
      }}
    >
      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          Where
        </h2>
        <p className="text-xs text-zinc-500">The page in this product the case starts on.</p>
        <Field label="Route or page">
          <input
            required
            disabled={disabled}
            value={prompt.where.route}
            onChange={(event) =>
              update({ ...prompt, where: { route: event.target.value } })
            }
            placeholder="/crm/viewings"
            className={inputClass}
          />
        </Field>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          When
        </h2>
        <p className="text-xs text-zinc-500">
          Preconditions: who is signed in, which records exist, any relative time.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Persona">
            <input
              disabled={disabled}
              value={prompt.when.persona ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: { ...prompt.when, persona: event.target.value },
                })
              }
              placeholder="logged-in admin"
              className={inputClass}
            />
          </Field>
          <Field label="Timing">
            <input
              disabled={disabled}
              value={prompt.when.timing ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: { ...prompt.when, timing: event.target.value },
                })
              }
              placeholder="tomorrow 10:00"
              className={inputClass}
            />
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">Fixtures</span>
            {disabled ? null : (
              <button
                type="button"
                className={ghostBtn}
                onClick={() =>
                  update({
                    ...prompt,
                    when: {
                      ...prompt.when,
                      fixtures: [...prompt.when.fixtures, { kind: "contact", label: "" }],
                    },
                  })
                }
              >
                Add fixture
              </button>
            )}
          </div>
          {prompt.when.fixtures.map((fixture, index) => (
            <div key={`${fixture.kind}-${index}`} className="grid grid-cols-[8rem_1fr_auto] gap-2">
              <input
                disabled={disabled}
                value={fixture.kind}
                onChange={(event) => {
                  const fixtures = [...prompt.when.fixtures];
                  fixtures[index] = { ...fixture, kind: event.target.value };
                  update({ ...prompt, when: { ...prompt.when, fixtures } });
                }}
                placeholder="kind"
                className={inputClass}
              />
              <input
                disabled={disabled}
                value={fixture.label}
                onChange={(event) => {
                  const fixtures = [...prompt.when.fixtures];
                  fixtures[index] = { ...fixture, label: event.target.value };
                  update({ ...prompt, when: { ...prompt.when, fixtures } });
                }}
                placeholder="Jane"
                className={inputClass}
              />
              {disabled ? (
                <span />
              ) : (
                <button
                  type="button"
                  className={ghostBtn}
                  onClick={() =>
                    update({
                      ...prompt,
                      when: {
                        ...prompt.when,
                        fixtures: prompt.when.fixtures.filter((_, i) => i !== index),
                      },
                    })
                  }
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">
          What
        </h2>
        <p className="text-xs text-zinc-500">The behaviour to exercise and how you will know it worked.</p>
        <Field label="Title">
          <input
            required
            disabled={disabled}
            value={prompt.what.title}
            onChange={(event) =>
              update({ ...prompt, what: { ...prompt.what, title: event.target.value } })
            }
            placeholder="Schedule a virtual viewing"
            className={inputClass}
          />
        </Field>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-zinc-500">
              {disabled ? "Steps" : "Steps · drag to reorder"}
            </span>
            {disabled ? null : (
              <button
                type="button"
                className={ghostBtn}
                onClick={() =>
                  update({
                    ...prompt,
                    what: {
                      ...prompt.what,
                      steps: [
                        ...prompt.what.steps,
                        { id: crypto.randomUUID(), intent: "click" },
                      ],
                    },
                  })
                }
              >
                Add step
              </button>
            )}
          </div>
          {prompt.what.steps.map((step, index) => (
            <div
              key={step.id ?? `step-${index}`}
              onDragOver={(event) => {
                if (disabled) {
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }}
              onDragEnter={(event) => {
                if (disabled) {
                  return;
                }
                event.currentTarget.classList.add("border-zinc-400");
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  event.currentTarget.classList.remove("border-zinc-400");
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.currentTarget.classList.remove("border-zinc-400");
                const from = Number(event.dataTransfer.getData("text/plain"));
                const source = Number.isFinite(from) ? from : dragIndex;
                if (source !== null) {
                  update({
                    ...prompt,
                    what: {
                      ...prompt.what,
                      steps: moveStep(prompt.what.steps, source, index),
                    },
                  });
                }
                setDragIndex(null);
              }}
              className={`flex gap-2 rounded-md border border-zinc-800 p-2 ${
                dragIndex === index ? "opacity-50" : ""
              }`}
            >
              {disabled ? null : (
                <div
                  role="button"
                  tabIndex={0}
                  draggable
                  aria-label={`Drag to reorder step ${index + 1}`}
                  title="Drag to reorder"
                  className="mt-1 flex h-7 w-4 shrink-0 cursor-grab flex-col items-center justify-center self-start text-zinc-600 active:cursor-grabbing"
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", String(index));
                    setDragIndex(index);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                  }}
                >
                  <span className="grid grid-cols-2 gap-0.5">
                    {Array.from({ length: 6 }, (_, dot) => (
                      <span key={dot} className="h-0.5 w-0.5 rounded-full bg-zinc-500" />
                    ))}
                  </span>
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-4">
                <select
                  disabled={disabled}
                  value={step.intent}
                  onChange={(event) => {
                    const steps = [...prompt.what.steps];
                    steps[index] = {
                      ...step,
                      intent: event.target.value as (typeof INTENTS)[number],
                    };
                    update({ ...prompt, what: { ...prompt.what, steps } });
                  }}
                  className={inputClass}
                >
                  {INTENTS.map((intent) => (
                    <option key={intent} value={intent}>
                      {intent}
                    </option>
                  ))}
                </select>
                <input
                  disabled={disabled}
                  value={step.route ?? ""}
                  onChange={(event) => {
                    const steps = [...prompt.what.steps];
                    steps[index] = { ...step, route: event.target.value || undefined };
                    update({ ...prompt, what: { ...prompt.what, steps } });
                  }}
                  placeholder="route"
                  className={inputClass}
                />
                <input
                  disabled={disabled}
                  value={step.target ?? ""}
                  onChange={(event) => {
                    const steps = [...prompt.what.steps];
                    steps[index] = { ...step, target: event.target.value || undefined };
                    update({ ...prompt, what: { ...prompt.what, steps } });
                  }}
                  placeholder="target"
                  className={inputClass}
                />
                <div className="flex gap-2">
                  <input
                    disabled={disabled}
                    value={step.value ?? ""}
                    onChange={(event) => {
                      const steps = [...prompt.what.steps];
                      steps[index] = { ...step, value: event.target.value || undefined };
                      update({ ...prompt, what: { ...prompt.what, steps } });
                    }}
                    placeholder="value"
                    className={inputClass}
                  />
                  {disabled || prompt.what.steps.length < 2 ? null : (
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() =>
                        update({
                          ...prompt,
                          what: {
                            ...prompt.what,
                            steps: prompt.what.steps.filter((_, i) => i !== index),
                          },
                        })
                      }
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
                <select
                  disabled={disabled}
                  value={stepGuardMode(step)}
                  onChange={(event) => {
                    const steps = [...prompt.what.steps];
                    steps[index] = setStepGuard(
                      step,
                      event.target.value as "none" | "if" | "unless",
                      stepGuardText(step),
                    );
                    update({ ...prompt, what: { ...prompt.what, steps } });
                  }}
                  className={inputClass}
                >
                  <option value="none">always</option>
                  <option value="if">if visible</option>
                  <option value="unless">unless visible</option>
                </select>
                <textarea
                  disabled={disabled || stepGuardMode(step) === "none"}
                  value={stepGuardText(step)}
                  onChange={(event) => {
                    const steps = [...prompt.what.steps];
                    steps[index] = setStepGuard(step, stepGuardMode(step), event.target.value);
                    update({ ...prompt, what: { ...prompt.what, steps } });
                  }}
                  onKeyDown={(event) => event.stopPropagation()}
                  rows={2}
                  placeholder={"Accept cookies"}
                  className={inputClass}
                />
              </div>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-zinc-500">Expect to see (one phrase per line)</span>
          <textarea
            disabled={disabled}
            value={expectText}
            onChange={(event) => setExpectsFromText(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
            rows={3}
            placeholder={"Jane\n12 Oak Street"}
            className={inputClass}
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            disabled={disabled}
            checked={prompt.what.expects.some((expect) => expect.kind === "no_js_errors")}
            onChange={(event) => {
              const without = prompt.what.expects.filter((expect) => expect.kind !== "no_js_errors");
              update({
                ...prompt,
                what: {
                  ...prompt.what,
                  expects: event.target.checked
                    ? [...without, { kind: "no_js_errors" }]
                    : without,
                },
              });
            }}
          />
          No JS errors
        </label>
      </section>

      {readOnly || !onSubmit ? null : (
        <button
          type="submit"
          disabled={busy}
          className="self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
        >
          {busy ? "Saving…" : submitLabel ?? "Save case"}
        </button>
      )}
    </form>
  );
}

function stepGuardMode(step: CasePrompt["what"]["steps"][number]): "none" | "if" | "unless" {
  if (step.if) {
    return "if";
  }
  if (step.unless) {
    return "unless";
  }
  return "none";
}

function stepGuardText(step: CasePrompt["what"]["steps"][number]): string {
  const guard = step.if ?? step.unless;
  if (!guard) {
    return "";
  }
  if (guard.kind === "visible_text") {
    return guard.texts.join(", ");
  }
  return `${guard.target} is ${guard.value}`;
}

function setStepGuard(
  step: CasePrompt["what"]["steps"][number],
  mode: "none" | "if" | "unless",
  text: string,
): CasePrompt["what"]["steps"][number] {
  const next = { ...step };
  delete next.if;
  delete next.unless;
  if (mode === "none") {
    return next;
  }
  const value = text.replace(/[\r\n]+/g, " ");
  const guard = /\s+is\s+/.test(value.trim())
    ? (() => {
        const parts = value.split(/\s+is\s+/);
        return {
          kind: "field_or_text" as const,
          target: parts[0] ?? value,
          value: parts.slice(1).join(" is "),
        };
      })()
    : { kind: "visible_text" as const, texts: [value] };
  if (mode === "if") {
    next.if = guard;
  } else {
    next.unless = guard;
  }
  return next;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500 disabled:opacity-70";

const ghostBtn = "text-[11px] text-zinc-400 hover:text-zinc-200";
