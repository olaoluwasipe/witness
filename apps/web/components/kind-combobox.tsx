"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  TARGET_KIND_DEFS,
  TARGET_KIND_GROUPS,
  type TargetKind,
  type TargetKindDef,
  type TargetKindGroup,
} from "@witnessai/schema";

const GROUP_LABEL: Record<TargetKindGroup, string> = {
  common: "Common",
  form: "Form",
  text: "Text",
  structure: "Structure",
  relative: "Relative",
};

function matchesQuery(def: TargetKindDef, query: string) {
  if (!query) {
    return true;
  }
  const haystack = [def.id, def.label, def.group, ...def.aliases].join(" ").toLowerCase();
  return haystack.includes(query);
}

const NO_OMIT: readonly TargetKind[] = [];

export function KindCombobox({
  value,
  disabled,
  onChange,
  omit = NO_OMIT,
  className,
}: {
  value: TargetKind;
  disabled: boolean;
  onChange: (kind: TargetKind) => void;
  omit?: readonly TargetKind[];
  className?: string;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const selected = TARGET_KIND_DEFS.find((def) => def.id === value) ?? TARGET_KIND_DEFS[0];
  const filter = open ? query.trim().toLowerCase() : "";
  const omitted = omit.join(",");
  const filtered = useMemo(() => {
    const skip = new Set(omitted === "" ? [] : omitted.split(","));
    return TARGET_KIND_DEFS.filter(
      (def) => matchesQuery(def, filter) && (!skip.has(def.id) || def.id === value),
    );
  }, [filter, omitted, value]);
  const groups = TARGET_KIND_GROUPS.map((group) => ({
    group,
    items: filtered.filter((def) => def.group === group),
  })).filter((entry) => entry.items.length > 0);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    const index = filtered.findIndex((def) => def.id === value);
    setActive(index < 0 ? 0 : index);
  }, [filtered, value, open]);

  function select(kind: TargetKind) {
    onChange(kind);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActive((index) => Math.min(index + 1, Math.max(filtered.length - 1, 0)));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const pick = filtered[active] ?? filtered[0];
      if (pick) {
        select(pick.id);
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    }
  }

  return (
    <div ref={rootRef} className={`relative min-w-0 ${className ?? ""}`}>
      <input
        ref={inputRef}
        disabled={disabled}
        role="combobox"
        aria-label="Element kind"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered[active] ? `${listId}-${filtered[active].id}` : undefined}
        value={open ? query : selected.id}
        placeholder="as"
        autoComplete="off"
        spellCheck={false}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500 disabled:opacity-70"
      />
      {open && !disabled ? (
        <div
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-[min(18rem,70vw)] overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 py-1 shadow-lg"
        >
          {groups.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-zinc-500">No matching kinds</div>
          ) : (
            groups.map(({ group, items }) => (
              <div key={group}>
                <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                  {GROUP_LABEL[group]}
                </div>
                {items.map((def) => {
                  const index = filtered.indexOf(def);
                  const isActive = index === active;
                  const isSelected = def.id === value;
                  return (
                    <button
                      key={def.id}
                      id={`${listId}-${def.id}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => select(def.id)}
                      className={`flex w-full items-baseline justify-between gap-3 px-2 py-1 text-left text-xs ${
                        isActive ? "bg-zinc-800 text-zinc-100" : "text-zinc-300"
                      }`}
                    >
                      <span>{def.id}</span>
                      <span className="truncate text-[11px] text-zinc-500">{def.label}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
