"use client";

import { useId, useState, type ReactNode } from "react";
import { type CasePrompt, type CasePromptActionStep, type CasePromptStep, CASE_CATEGORIES, CASE_SEVERITIES, isAnonymousPersona, shouldUseSavedLogin } from "@witnessai/schema";
import { KindCombobox } from "./kind-combobox";
import { CheckEditor, ExpectEditor, emptyCheck } from "./check-editor";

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
  const used = new Set<string>();
  collectStepIds(prompt.what.steps, used);
  const assigned = assignStepIds(prompt.what.steps, used);
  return assigned.changed ? { ...prompt, what: { ...prompt.what, steps: assigned.steps } } : prompt;
}

function collectStepIds(steps: CasePromptStep[], used: Set<string>) {
  for (const step of steps) {
    if (step.id) {
      used.add(step.id);
    }
    if (step.intent === "branch") {
      collectStepIds(step.then, used);
      collectStepIds(step.else, used);
    }
  }
}

function assignStepIds(
  steps: CasePromptStep[],
  used: Set<string>,
): { steps: CasePromptStep[]; changed: boolean } {
  let changed = false;
  const next = steps.map((step, index) => {
    let current = step;
    if (!current.id) {
      changed = true;
      let id = `s${index + 1}`;
      while (used.has(id)) {
        id = `s${index + 1}-${used.size}`;
      }
      used.add(id);
      current = { ...current, id };
    }
    if (current.intent === "branch") {
      const thenAssigned = assignStepIds(current.then, used);
      const elseAssigned = assignStepIds(current.else, used);
      if (thenAssigned.changed || elseAssigned.changed) {
        changed = true;
        current = { ...current, then: thenAssigned.steps, else: elseAssigned.steps };
      }
    }
    return current;
  });
  return { steps: next, changed };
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

function emptyAction(): CasePromptActionStep {
  return { id: crypto.randomUUID(), intent: "click" };
}

function emptyBranch(): CasePromptStep {
  return {
    id: crypto.randomUUID(),
    intent: "branch",
    check: { kind: "visible_text", texts: [""] },
    then: [emptyAction()],
    else: [emptyAction()],
  };
}

export function CaseForm({
  prompt,
  onChange,
  onSubmit,
  submitLabel,
  busy,
  readOnly,
  personas = [],
  files = [],
  folders = [],
}: {
  prompt: CasePrompt;
  onChange?: (prompt: CasePrompt) => void;
  onSubmit?: () => void;
  submitLabel?: string;
  busy?: boolean;
  readOnly?: boolean;
  personas?: string[];
  files?: string[];
  folders?: string[];
}) {
  const disabled = Boolean(readOnly);
  const categoryListId = useId();
  const personaListId = useId();
  const folderListId = useId();

  function update(next: CasePrompt) {
    onChange?.(next);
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
              list={personaListId}
              value={prompt.when.persona ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: { ...prompt.when, persona: event.target.value },
                })
              }
              placeholder="owner"
              className={inputClass}
            />
            <datalist id={personaListId}>
              <option value="anonymous visitor" />
              {personas.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            {personaHint(prompt.when.persona, personas, shouldUseSavedLogin(prompt.when)) ? (
              <span className="text-[11px] text-amber-300">
                {personaHint(prompt.when.persona, personas, shouldUseSavedLogin(prompt.when))}
              </span>
            ) : null}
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
          <Field label="Severity">
            <select
              disabled={disabled}
              value={prompt.when.severity ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: {
                    ...prompt.when,
                    severity: (event.target.value || undefined) as CasePrompt["when"]["severity"],
                  },
                })
              }
              className={`w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs outline-none focus:border-zinc-500 disabled:opacity-70 ${
                prompt.when.severity ? severityTone(prompt.when.severity) : "text-zinc-100"
              }`}
            >
              <option value="" className="text-zinc-100">
                none
              </option>
              {CASE_SEVERITIES.map((severity) => (
                <option key={severity} value={severity} className={severityTone(severity)}>
                  {severity}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <input
              disabled={disabled}
              list={categoryListId}
              value={prompt.when.category ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: { ...prompt.when, category: event.target.value || undefined },
                })
              }
              placeholder="tenant"
              className={inputClass}
            />
            <datalist id={categoryListId}>
              {CASE_CATEGORIES.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          </Field>
          <Field label="Folder">
            <input
              disabled={disabled}
              list={folderListId}
              value={prompt.when.folder ?? ""}
              onChange={(event) =>
                update({
                  ...prompt,
                  when: { ...prompt.when, folder: event.target.value || undefined },
                })
              }
              placeholder="RBAC"
              className={inputClass}
            />
            <datalist id={folderListId}>
              {folders.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            disabled={disabled}
            checked={shouldUseSavedLogin(prompt.when)}
            onChange={(event) =>
              update({
                ...prompt,
                when: { ...prompt.when, useSavedLogin: event.target.checked },
              })
            }
          />
          Use saved login
        </label>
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
          <p className="text-[11px] text-zinc-600">Labels you seed yourself. They show on the run as Assumed.</p>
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
        <StepList
          steps={prompt.what.steps}
          disabled={disabled}
          minCount={1}
          files={files}
          onChange={(steps) => update({ ...prompt, what: { ...prompt.what, steps } })}
        />
        <ExpectEditor
          expects={prompt.what.expects}
          disabled={disabled}
          onChange={(expects) => update({ ...prompt, what: { ...prompt.what, expects } })}
        />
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

function StepList({
  steps,
  onChange,
  disabled,
  minCount,
  files,
}: {
  steps: CasePromptStep[];
  onChange: (steps: CasePromptStep[]) => void;
  disabled: boolean;
  minCount: number;
  files: string[];
}) {
  const listId = useId();
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  function patch(index: number, next: CasePromptStep) {
    const copy = [...steps];
    copy[index] = next;
    onChange(copy);
  }

  function insertAfter(index: number, item: CasePromptStep) {
    const next = [...steps];
    next.splice(index + 1, 0, item);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-zinc-500">
          {disabled ? "Steps" : "Steps · drag to reorder"}
        </span>
        {disabled || steps.length > 0 ? null : (
          <InsertButtons
            onAddStep={() => onChange([emptyAction()])}
            onAddIf={() => onChange([emptyBranch()])}
          />
        )}
      </div>
      {steps.map((step, index) => (
        <div key={step.id ?? `${listId}-${index}`} className="flex flex-col gap-1">
          <div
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
              const payload = event.dataTransfer.getData("text/plain");
              const [sourceList, fromRaw] = payload.split(":");
              if (sourceList !== listId) {
                setDragIndex(null);
                return;
              }
              const from = Number(fromRaw);
              const source = Number.isFinite(from) ? from : dragIndex;
              if (source !== null) {
                onChange(moveStep(steps, source, index));
              }
              setDragIndex(null);
            }}
            className={`flex gap-2 rounded-md border p-2 ${
              step.intent === "branch" ? "border-zinc-700 bg-zinc-950/60" : "border-zinc-800"
            } ${dragIndex === index ? "opacity-50" : ""}`}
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
                  event.dataTransfer.setData("text/plain", `${listId}:${index}`);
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
            {step.intent === "branch" ? (
              <BranchCard
                step={step}
                disabled={disabled}
                files={files}
                canRemove={steps.length > minCount}
                onChange={(next) => patch(index, next)}
                onRemove={() => onChange(steps.filter((_, i) => i !== index))}
              />
            ) : (
              <ActionCard
                step={step}
                disabled={disabled}
                files={files}
                canRemove={steps.length > minCount}
                onChange={(next) => patch(index, next)}
                onRemove={() => onChange(steps.filter((_, i) => i !== index))}
              />
            )}
          </div>
          {disabled ? null : (
            <InsertButtons
              onAddStep={() => insertAfter(index, emptyAction())}
              onAddIf={() => insertAfter(index, emptyBranch())}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function InsertButtons({
  onAddStep,
  onAddIf,
}: {
  onAddStep: () => void;
  onAddIf: () => void;
}) {
  return (
    <div className="flex items-center gap-3 pl-6">
      <button type="button" className={ghostBtn} onClick={onAddStep}>
        Add step
      </button>
      <button type="button" className={ghostBtn} onClick={onAddIf}>
        Add If
      </button>
    </div>
  );
}

function ActionCard({
  step,
  disabled,
  canRemove,
  files,
  onChange,
  onRemove,
}: {
  step: CasePromptActionStep;
  disabled: boolean;
  canRemove: boolean;
  files: string[];
  onChange: (step: CasePromptActionStep) => void;
  onRemove: () => void;
}) {
  const fileListId = useId();
  const usesFile = isFileValueStep(step);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[7rem_minmax(8.5rem,11rem)_1fr_1fr_1fr]">
        <select
          disabled={disabled}
          value={step.intent}
          onChange={(event) => {
            const intent = event.target.value as (typeof INTENTS)[number];
            onChange({
              ...step,
              intent,
              secret: intent === "set" || intent === "choose" ? step.secret : undefined,
            });
          }}
          className={inputClass}
        >
          {INTENTS.map((intent) => (
            <option key={intent} value={intent}>
              {intent}
            </option>
          ))}
        </select>
        <KindCombobox
          disabled={disabled || step.intent === "navigate"}
          value={step.as ?? "any"}
          onChange={(kind) => onChange({ ...step, as: kind === "any" ? undefined : kind })}
        />
        <input
          disabled={disabled}
          value={step.route ?? ""}
          onChange={(event) => onChange({ ...step, route: event.target.value || undefined })}
          placeholder="route"
          className={inputClass}
        />
        <input
          disabled={disabled}
          value={step.target ?? ""}
          onChange={(event) => onChange({ ...step, target: event.target.value || undefined })}
          placeholder="target"
          className={inputClass}
        />
        <div className="flex gap-2">
          {usesFile ? (
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <input
                disabled={disabled}
                list={fileListId}
                value={step.value ?? ""}
                onChange={(event) => onChange({ ...step, value: event.target.value || undefined })}
                placeholder={files.length ? "file name" : "upload in Files"}
                className={inputClass}
              />
              <datalist id={fileListId}>
                {files.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          ) : (
            <input
              disabled={disabled}
              type={step.secret ? "password" : "text"}
              autoComplete="off"
              value={step.value ?? ""}
              onChange={(event) => onChange({ ...step, value: event.target.value || undefined })}
              placeholder="value"
              className={inputClass}
            />
          )}
          {disabled || !canRemove ? null : (
            <button type="button" className={ghostBtn} onClick={onRemove}>
              ×
            </button>
          )}
        </div>
      </div>
      {(step.intent === "set" || step.intent === "choose") && !usesFile ? (
        <label className="flex items-center gap-1.5 text-[10px] text-zinc-500">
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(step.secret)}
            onChange={(event) =>
              onChange({ ...step, secret: event.target.checked ? true : undefined })
            }
          />
          Secret — encrypted at rest, hidden in English and the run log
        </label>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-[8rem_1fr]">
        <select
          disabled={disabled}
          value={stepGuardMode(step)}
          onChange={(event) =>
            onChange(setStepGuard(step, event.target.value as "none" | "if" | "unless", step.if ?? step.unless ?? emptyCheck()))
          }
          className={inputClass}
        >
          <option value="none">always</option>
          <option value="if">if</option>
          <option value="unless">unless</option>
        </select>
        {stepGuardMode(step) === "none" ? (
          <p className="py-1.5 text-[11px] text-zinc-600">Runs every time.</p>
        ) : (
          <CheckEditor
            value={(step.if ?? step.unless) ?? emptyCheck()}
            disabled={disabled}
            onChange={(guard) => onChange(setStepGuard(step, stepGuardMode(step), guard))}
          />
        )}
      </div>
    </div>
  );
}

function BranchCard({
  step,
  disabled,
  canRemove,
  files,
  onChange,
  onRemove,
}: {
  step: Extract<CasePromptStep, { intent: "branch" }>;
  disabled: boolean;
  canRemove: boolean;
  files: string[];
  onChange: (step: CasePromptStep) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <div className="flex items-start gap-2">
        <span className="mt-1.5 w-8 shrink-0 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          If
        </span>
        <CheckEditor
          value={step.check}
          disabled={disabled}
          onChange={(check) => onChange({ ...step, check })}
        />
        {disabled || !canRemove ? null : (
          <button type="button" className={ghostBtn} onClick={onRemove}>
            ×
          </button>
        )}
      </div>
      <div className="rounded-md border border-zinc-800 p-2">
        <p className="mb-2 text-[11px] font-semibold tracking-wider text-emerald-400/80 uppercase">
          Yes
        </p>
        <StepList
          steps={step.then}
          disabled={disabled}
          minCount={0}
          files={files}
          onChange={(then) => onChange({ ...step, then })}
        />
      </div>
      <div className="rounded-md border border-zinc-800 p-2">
        <p className="mb-2 text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
          No
        </p>
        <StepList
          steps={step.else}
          disabled={disabled}
          minCount={0}
          files={files}
          onChange={(elseSteps) => onChange({ ...step, else: elseSteps })}
        />
      </div>
    </div>
  );
}

function isFileValueStep(step: CasePromptActionStep) {
  return String(step.as ?? "") === "file";
}

function stepGuardMode(step: CasePromptActionStep): "none" | "if" | "unless" {
  if (step.if) {
    return "if";
  }
  if (step.unless) {
    return "unless";
  }
  return "none";
}

function setStepGuard(
  step: CasePromptActionStep,
  mode: "none" | "if" | "unless",
  guard: NonNullable<CasePromptActionStep["if"]>,
): CasePromptActionStep {
  const next = { ...step };
  delete next.if;
  delete next.unless;
  if (mode === "none") {
    return next;
  }
  if (mode === "if") {
    next.if = guard;
  } else {
    next.unless = guard;
  }
  return next;
}

function personaHint(persona: string | undefined, names: string[], wantsLogin: boolean) {
  if (!wantsLogin) {
    return null;
  }
  if (isAnonymousPersona(persona)) {
    return names.length === 0 ? "Add a named login on this product, or turn off Use saved login." : null;
  }
  const wanted = persona?.trim().toLowerCase() ?? "";
  if (names.some((name) => name.toLowerCase() === wanted)) {
    return null;
  }
  return `No login named "${persona?.trim()}" on this product`;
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

function severityTone(severity: string | undefined) {
  if (severity === "blocker") {
    return "text-red-400";
  }
  if (severity === "high") {
    return "text-orange-400";
  }
  if (severity === "medium") {
    return "text-amber-300";
  }
  return "text-zinc-500";
}

const ghostBtn = "text-[11px] text-zinc-400 hover:text-zinc-200";
