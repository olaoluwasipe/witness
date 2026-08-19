"use client";

import type { CasePrompt, StepGuard, TargetKind } from "@witnessai/schema";
import { KindCombobox } from "./kind-combobox";

const inputClass =
  "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500 disabled:opacity-70";

export type CheckKind = StepGuard["kind"];

const CHECK_KINDS: Array<{ id: CheckKind | "no_js_errors"; label: string }> = [
  { id: "visible_text", label: "text" },
  { id: "field_or_text", label: "field" },
  { id: "url", label: "url" },
  { id: "http_status", label: "status" },
  { id: "element_count", label: "count" },
];

export function emptyCheck(kind: CheckKind = "visible_text"): StepGuard {
  if (kind === "field_or_text") {
    return { kind, target: "", value: "" };
  }
  if (kind === "url") {
    return { kind, value: "", match: "contains" };
  }
  if (kind === "http_status") {
    return { kind, status: 403, url: "" };
  }
  if (kind === "element_count") {
    return { kind, target: "", count: 0 };
  }
  return { kind: "visible_text", texts: [""] };
}

export function CheckEditor({
  value,
  disabled,
  onChange,
}: {
  value: StepGuard;
  disabled: boolean;
  onChange: (value: StepGuard) => void;
}) {
  return (
    <div className="grid min-w-0 gap-2 sm:grid-cols-[7rem_1fr]">
      <select
        disabled={disabled}
        value={value.kind}
        onChange={(event) => onChange(emptyCheck(event.target.value as CheckKind))}
        className={inputClass}
        aria-label="Check kind"
      >
        {CHECK_KINDS.map((kind) => (
          <option key={kind.id} value={kind.id}>
            {kind.label}
          </option>
        ))}
      </select>
      <CheckFields value={value} disabled={disabled} onChange={onChange} />
    </div>
  );
}

function CheckFields({
  value,
  disabled,
  onChange,
}: {
  value: StepGuard;
  disabled: boolean;
  onChange: (value: StepGuard) => void;
}) {
  if (value.kind === "visible_text") {
    return (
      <input
        disabled={disabled}
        value={value.texts.join("\n")}
        onChange={(event) =>
          onChange({ kind: "visible_text", texts: event.target.value.split(/\n/).map((line) => line) })
        }
        placeholder="Accept cookies"
        className={inputClass}
      />
    );
  }
  if (value.kind === "field_or_text") {
    return (
      <div className="grid grid-cols-2 gap-2">
        <input
          disabled={disabled}
          value={value.target}
          onChange={(event) => onChange({ ...value, target: event.target.value })}
          placeholder="Email"
          className={inputClass}
        />
        <input
          disabled={disabled}
          value={value.value}
          onChange={(event) => onChange({ ...value, value: event.target.value })}
          placeholder="owner@example.com"
          className={inputClass}
        />
      </div>
    );
  }
  if (value.kind === "url") {
    return (
      <div className="grid grid-cols-[6.5rem_1fr] gap-2">
        <select
          disabled={disabled}
          value={value.match ?? "contains"}
          onChange={(event) =>
            onChange({ ...value, match: event.target.value as "contains" | "equals" })
          }
          className={inputClass}
        >
          <option value="contains">contains</option>
          <option value="equals">equals</option>
        </select>
        <input
          disabled={disabled}
          value={value.value}
          onChange={(event) => onChange({ ...value, value: event.target.value })}
          placeholder="/dashboard"
          className={inputClass}
        />
      </div>
    );
  }
  if (value.kind === "http_status") {
    return (
      <div className="grid grid-cols-[4.5rem_5rem_1fr] gap-2">
        <input
          disabled={disabled}
          type="number"
          value={value.status}
          onChange={(event) => onChange({ ...value, status: Number(event.target.value) })}
          className={inputClass}
        />
        <input
          disabled={disabled}
          value={value.method ?? ""}
          onChange={(event) => onChange({ ...value, method: event.target.value || undefined })}
          placeholder="GET"
          className={inputClass}
        />
        <input
          disabled={disabled}
          value={value.url}
          onChange={(event) => onChange({ ...value, url: event.target.value })}
          placeholder="/api/admin"
          className={inputClass}
        />
      </div>
    );
  }
  return (
    <div className="grid grid-cols-[4.5rem_1fr_7rem] gap-2">
      <input
        disabled={disabled}
        type="number"
        min={0}
        value={value.count}
        onChange={(event) => onChange({ ...value, count: Number(event.target.value) })}
        className={inputClass}
      />
      <input
        disabled={disabled}
        value={value.target}
        onChange={(event) => onChange({ ...value, target: event.target.value })}
        placeholder="Contacts"
        className={inputClass}
      />
      <KindCombobox
        disabled={disabled}
        value={value.as ?? "any"}
        onChange={(kind) => onChange({ ...value, as: kind === "any" ? undefined : (kind as TargetKind) })}
      />
    </div>
  );
}

export function ExpectEditor({
  expects,
  disabled,
  onChange,
}: {
  expects: CasePrompt["what"]["expects"];
  disabled: boolean;
  onChange: (expects: CasePrompt["what"]["expects"]) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-zinc-500">Expects</span>
        {disabled ? null : (
          <button
            type="button"
            className="text-[11px] text-zinc-400 hover:text-zinc-200"
            onClick={() => onChange([...expects, { kind: "visible_text", texts: [""] }])}
          >
            Add expect
          </button>
        )}
      </div>
      {expects.map((expect, index) => (
        <div key={`${expect.kind}-${index}`} className="flex items-start gap-2">
          <select
            disabled={disabled}
            value={expect.kind}
            onChange={(event) => {
              const kind = event.target.value;
              const next = [...expects];
              next[index] =
                kind === "no_js_errors" ? { kind: "no_js_errors" } : emptyCheck(kind as CheckKind);
              onChange(next);
            }}
            className={`${inputClass} max-w-[7rem]`}
          >
            {CHECK_KINDS.map((kind) => (
              <option key={kind.id} value={kind.id}>
                {kind.label}
              </option>
            ))}
            <option value="no_js_errors">no JS</option>
          </select>
          <div className="min-w-0 flex-1">
            {expect.kind === "no_js_errors" ? (
              <p className="py-1.5 text-[11px] text-zinc-500">Fail if the page logs console errors.</p>
            ) : (
              <CheckFields value={expect} disabled={disabled} onChange={(value) => {
                const next = [...expects];
                next[index] = value;
                onChange(next);
              }} />
            )}
          </div>
          {disabled ? null : (
            <button
              type="button"
              className="text-[11px] text-zinc-400 hover:text-zinc-200"
              onClick={() => onChange(expects.filter((_, i) => i !== index))}
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
