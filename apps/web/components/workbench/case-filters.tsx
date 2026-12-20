"use client";

import { useState } from "react";
import { CASE_SEVERITIES } from "@witnessai/schema";
import type { CaseFacets } from "./types";
import { severityTone } from "./helpers";

/** Search and filters over a product's cases, with the Run all / visible / untested buttons. */
export function CaseFilters({
  facets,
  caseQuery,
  setCaseQuery,
  personaFilter,
  setPersonaFilter,
  severityFilter,
  setSeverityFilter,
  categoryFilter,
  setCategoryFilter,
  personaOptions,
  categoryOptions,
  searching,
  runBlocked,
  onRunAll,
  onRunVisible,
  onRunUntested,
}: {
  facets: CaseFacets;
  caseQuery: string;
  setCaseQuery: (value: string) => void;
  personaFilter: string;
  setPersonaFilter: (value: string) => void;
  severityFilter: string;
  setSeverityFilter: (value: string) => void;
  categoryFilter: string;
  setCategoryFilter: (value: string) => void;
  personaOptions: string[];
  categoryOptions: string[];
  searching: boolean;
  /** Busy, a run going, or not allowed to run. */
  runBlocked: boolean;
  onRunAll: () => void;
  onRunVisible: () => void;
  onRunUntested: () => void;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = [personaFilter, severityFilter, categoryFilter].filter((item) => item.trim()).length;
  return (
        <div className="flex flex-col gap-2 border-b border-zinc-800 px-3 py-2">
          <div className="flex items-center gap-2">
            <input
              value={caseQuery}
              onChange={(event) => setCaseQuery(event.target.value)}
              placeholder="Search cases"
              aria-label="Search cases"
              className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500"
            />
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-label={filtersOpen ? "Hide filters" : "Show filters"}
              onClick={() => setFiltersOpen((open) => !open)}
              className={`shrink-0 text-[11px] ${
                filtersOpen || activeFilterCount > 0
                  ? "text-zinc-200"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Filters
              {activeFilterCount > 0 ? (
                <span className="ml-1 font-mono text-[10px] text-amber-300">{activeFilterCount}</span>
              ) : null}
            </button>
          </div>
          {filtersOpen ? (
            <>
              <select
                value={personaFilter}
                onChange={(event) => setPersonaFilter(event.target.value)}
                aria-label="Filter by persona"
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
              >
                <option value="">All personas</option>
                {personaOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={severityFilter}
                  onChange={(event) => setSeverityFilter(event.target.value)}
                  aria-label="Filter by severity"
                  className={`w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs outline-none focus:border-zinc-500 ${
                    severityFilter ? severityTone(severityFilter) : "text-zinc-100"
                  }`}
                >
                  <option value="" className="text-zinc-100">
                    All severities
                  </option>
                  {CASE_SEVERITIES.map((severity) => (
                    <option key={severity} value={severity} className={severityTone(severity)}>
                      {severity}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  aria-label="Filter by category"
                  className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
                >
                  <option value="">All categories</option>
                  {categoryOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <button
              type="button"
              disabled={runBlocked || facets.total === 0}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
              onClick={onRunAll}
            >
              Run all
            </button>
            <button
              type="button"
              disabled={runBlocked || searching || facets.matching === 0}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
              onClick={onRunVisible}
            >
              Run visible
            </button>
            <button
              type="button"
              disabled={runBlocked || facets.untested === 0}
              className="text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
              onClick={onRunUntested}
            >
              Run untested
            </button>
          </div>
        </div>
      
  );
}
