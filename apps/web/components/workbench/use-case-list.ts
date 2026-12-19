import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { orderFolderNames, uniquePersonaLabels } from "./helpers";
import type { CaseFacets, Product, ProductCase, RunSummary } from "./types";

/**
 * The explorer's case list, searched, filtered, and paged on the server
 * (GET /api/targets/:id/cases). Facets give every folder's count up front; a folder's rows load
 * when it is open, a page at a time. Run summaries refresh per case without reloading pages.
 */

export const ALL_GROUP = "*";
export const UNGROUPED_GROUP = "ungrouped";
const PAGE_SIZE = 100;
const PAGE_MAX = 200;
const SEARCH_DELAY_MS = 250;

type Group = { cases: ProductCase[]; nextCursor: string | null; loading: boolean };
export type CaseFilters = { q: string; persona: string; severity: string; category: string };
export type ScopeKey = string;

/** A folder's group key is its lower-cased name, like the collapsed-folder set. */
export function folderKey(name: string | null) {
  return name ? name.trim().toLowerCase() : UNGROUPED_GROUP;
}

function filterParams(filters: CaseFilters) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value.trim()) {
      params.set(name, value.trim());
    }
  }
  return params;
}

function scopeParams(params: URLSearchParams, key: ScopeKey, facets: CaseFacets | null) {
  if (key === UNGROUPED_GROUP) {
    params.set("ungrouped", "1");
  } else if (key !== ALL_GROUP) {
    params.set("folder", facets?.folders.find((folder) => folder.name.toLowerCase() === key)?.name ?? key);
  }
  return params;
}

function byCreated(a: ProductCase, b: ProductCase) {
  return a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt.localeCompare(b.createdAt);
}

export function useCaseList(product: Product | null, folderOrder: string[], collapsedFolders: Set<string>) {
  const productId = product?.id ?? null;
  const [caseQuery, setCaseQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [personaFilter, setPersonaFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [facets, setFacets] = useState<CaseFacets | null>(null);
  const [groups, setGroups] = useState<Record<ScopeKey, Group>>({});
  const [listError, setListError] = useState<string | null>(null);
  // Responses from an older filter set or product are dropped.
  const generation = useRef(0);
  // While facets and pages are being re-read, opening folders waits for the new facets.
  const reloading = useRef(0);
  const groupsRef = useRef(groups);
  groupsRef.current = groups;
  const facetsRef = useRef(facets);
  facetsRef.current = facets;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(caseQuery), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [caseQuery]);

  const filters = useMemo<CaseFilters>(
    () => ({ q: debouncedQuery, persona: personaFilter, severity: severityFilter, category: categoryFilter }),
    [debouncedQuery, personaFilter, severityFilter, categoryFilter],
  );
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const fetchPage = useCallback(
    async (key: ScopeKey, cursor: string | null, limit: number, currentFacets: CaseFacets | null) => {
      const params = scopeParams(filterParams(filtersRef.current), key, currentFacets);
      params.set("limit", String(limit));
      if (cursor) {
        params.set("cursor", cursor);
      }
      const response = await fetch(`/api/targets/${productId}/cases?${params}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as {
        cases?: ProductCase[];
        nextCursor?: string | null;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not load cases");
      }
      return { cases: data.cases ?? [], nextCursor: data.nextCursor ?? null };
    },
    [productId],
  );

  /** Which groups the explorer shows (open folders only), in display order. */
  const visibleKeys = useCallback(
    (currentFacets: CaseFacets | null) => {
      if (!currentFacets) {
        return [];
      }
      if (currentFacets.folders.length === 0) {
        return currentFacets.matching > 0 ? [ALL_GROUP] : [];
      }
      const keys = orderFolderNames(
        currentFacets.folders.map((folder) => folder.name),
        folderOrder,
      ).map((name) => name.toLowerCase());
      if (currentFacets.ungrouped > 0) {
        keys.push(UNGROUPED_GROUP);
      }
      return keys.filter((key) => !collapsedFolders.has(key));
    },
    [folderOrder, collapsedFolders],
  );

  /**
   * Re-read facets and every open group, keeping as many rows as were loaded (up to a page cap).
   * Resolves with the first row in display order, for picking a selection.
   */
  const reload = useCallback(async (options: { fresh?: boolean } = {}): Promise<ProductCase | null> => {
    if (!productId) {
      return null;
    }
    const mine = ++generation.current;
    reloading.current += 1;
    try {
      const params = filterParams(filtersRef.current);
      params.set("view", "facets");
      const response = await fetch(`/api/targets/${productId}/cases?${params}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as CaseFacets & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not load cases");
      }
      if (mine !== generation.current) {
        return null;
      }
      const keys = visibleKeys(data);
      const previous = groupsRef.current;
      const pages = await Promise.all(
        keys.map(async (key) => {
          const loaded = options.fresh ? 0 : (previous[key]?.cases.length ?? 0);
          const page = await fetchPage(key, null, Math.min(PAGE_MAX, Math.max(PAGE_SIZE, loaded)), data);
          return [key, { ...page, loading: false }] as const;
        }),
      );
      if (mine !== generation.current) {
        return null;
      }
      setFacets(data);
      setGroups(Object.fromEntries(pages));
      setListError(null);
      return pages.find(([, group]) => group.cases.length > 0)?.[1].cases[0] ?? null;
    } catch (err: unknown) {
      if (mine === generation.current) {
        setListError(err instanceof Error ? err.message : "Could not load cases");
      }
      return null;
    } finally {
      reloading.current -= 1;
    }
  }, [productId, fetchPage, visibleKeys]);

  // Another product: clear the list. New filters: keep showing the old rows until the new arrive.
  useEffect(() => {
    setFacets(null);
    setGroups({});
    groupsRef.current = {};
  }, [productId]);

  useEffect(() => {
    void reload({ fresh: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload reads filters through a ref
  }, [productId, filters]);

  const loadGroup = useCallback(
    async (key: ScopeKey, more = false) => {
      const current = groupsRef.current[key];
      if (current?.loading || (more && !current?.nextCursor) || (!more && current)) {
        return;
      }
      const mine = generation.current;
      setGroups((all) => ({
        ...all,
        [key]: { cases: current?.cases ?? [], nextCursor: current?.nextCursor ?? null, loading: true },
      }));
      try {
        const page = await fetchPage(key, more ? (current?.nextCursor ?? null) : null, PAGE_SIZE, facetsRef.current);
        if (mine !== generation.current) {
          return;
        }
        setGroups((all) => {
          // Keep rows already shown (an opened case slotted in early); sort them into place.
          const before = all[key]?.cases ?? [];
          const fetched = new Set(page.cases.map((item) => item.id));
          return {
            ...all,
            [key]: {
              cases: [...before.filter((item) => !fetched.has(item.id)), ...page.cases].sort(byCreated),
              nextCursor: page.nextCursor,
              loading: false,
            },
          };
        });
      } catch (err: unknown) {
        if (mine === generation.current) {
          setGroups((all) => ({ ...all, [key]: { ...(all[key] ?? { cases: [], nextCursor: null }), loading: false } }));
          setListError(err instanceof Error ? err.message : "Could not load cases");
        }
      }
    },
    [fetchPage],
  );

  // A folder opened (or newly shown) loads its first page.
  useEffect(() => {
    if (reloading.current > 0) {
      return;
    }
    for (const key of visibleKeys(facets)) {
      if (!groups[key]) {
        void loadGroup(key);
      }
    }
  }, [facets, groups, visibleKeys, loadGroup]);

  /** Replace run summaries on loaded rows (after a run starts or finishes). */
  const refreshCaseRuns = useCallback(
    async (caseIds: string[]) => {
      const ids = [...new Set(caseIds)].slice(0, 100);
      if (!productId || ids.length === 0) {
        return;
      }
      const response = await fetch(
        `/api/targets/${productId}/case-runs?ids=${ids.map(encodeURIComponent).join(",")}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as { cases?: Array<{ id: string; runs: RunSummary[] }> };
      const runsByCase = new Map((data.cases ?? []).map((item) => [item.id, item.runs]));
      setGroups((all) => {
        let changed = false;
        const next: Record<ScopeKey, Group> = {};
        for (const [key, group] of Object.entries(all)) {
          next[key] = {
            ...group,
            cases: group.cases.map((item) => {
              const runs = runsByCase.get(item.id);
              if (!runs) {
                return item;
              }
              changed = true;
              return { ...item, runs };
            }),
          };
        }
        return changed ? next : all;
      });
    },
    [productId],
  );

  /** Show a case in its new folder at once; the caller saves it and then reloads. */
  const moveRowLocally = useCallback((caseId: string, folder: string | null) => {
    const target = folder ? folderKey(folder) : UNGROUPED_GROUP;
    setGroups((all) => {
      let moved: ProductCase | null = null;
      let fromKey: string | null = null;
      const next: Record<ScopeKey, Group> = {};
      for (const [key, group] of Object.entries(all)) {
        const found = group.cases.find((item) => item.id === caseId);
        if (found) {
          moved = { ...found, folder };
          fromKey = key;
          next[key] = { ...group, cases: group.cases.filter((item) => item.id !== caseId) };
        } else {
          next[key] = group;
        }
      }
      if (moved && fromKey !== ALL_GROUP && next[target]) {
        next[target] = { ...next[target], cases: [...next[target].cases, moved].sort(byCreated) };
      } else if (moved && fromKey === ALL_GROUP) {
        next[ALL_GROUP] = { ...next[ALL_GROUP]!, cases: [...next[ALL_GROUP]!.cases, moved].sort(byCreated) };
      }
      return next;
    });
    setFacets((current) => {
      if (!current) {
        return current;
      }
      const row = Object.values(groupsRef.current)
        .flatMap((group) => group.cases)
        .find((item) => item.id === caseId);
      const from = row ? folderKey(row.folder) : null;
      if (from === target) {
        return current;
      }
      const folders = current.folders.map((entry) => ({ ...entry }));
      let ungrouped = current.ungrouped;
      const bump = (key: string | null, by: number, name: string | null) => {
        if (key === UNGROUPED_GROUP) {
          ungrouped += by;
          return;
        }
        const entry = folders.find((item) => item.name.toLowerCase() === key);
        if (entry) {
          entry.count += by;
        } else if (by > 0 && name) {
          folders.push({ name, count: by });
        }
      };
      bump(from, -1, null);
      bump(target, 1, folder);
      const allFolders =
        folder && !current.allFolders.some((name) => name.toLowerCase() === target)
          ? [...current.allFolders, folder].sort((a, b) => a.localeCompare(b))
          : current.allFolders;
      return {
        ...current,
        folders: folders.filter((entry) => entry.count > 0).sort((a, b) => a.name.localeCompare(b.name)),
        ungrouped,
        allFolders,
      };
    });
  }, []);

  /**
   * Show one case's row even when it sits beyond the loaded pages (a new or duplicated case is
   * added last): fetched by id under the current filters and slotted into its open group.
   */
  const revealCase = useCallback(
    async (caseId: string) => {
      if (!productId || Object.values(groupsRef.current).some((group) => group.cases.some((item) => item.id === caseId))) {
        return;
      }
      const params = filterParams(filtersRef.current);
      params.set("ids", caseId);
      const response = await fetch(`/api/targets/${productId}/cases?${params}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { cases?: ProductCase[] };
      const row = response.ok ? data.cases?.[0] : undefined;
      if (!row) {
        return;
      }
      const key = (facetsRef.current?.folders.length ?? 0) > 0 ? folderKey(row.folder) : ALL_GROUP;
      setGroups((all) => {
        const group = all[key];
        if (!group || group.cases.some((item) => item.id === row.id)) {
          return all;
        }
        return { ...all, [key]: { ...group, cases: [...group.cases, row].sort(byCreated) } };
      });
    },
    [productId],
  );

  /** Ids for a batch, with the explorer's filters (or none) and an optional folder or untested scope. */
  const fetchCaseIds = useCallback(
    async (scope: { key?: ScopeKey; filtered: boolean; untested?: boolean }) => {
      const params = scope.filtered ? filterParams(filtersRef.current) : new URLSearchParams();
      if (scope.key) {
        scopeParams(params, scope.key, facetsRef.current);
      }
      if (scope.untested) {
        params.set("untested", "1");
      }
      params.set("view", "ids");
      const response = await fetch(`/api/targets/${productId}/cases?${params}`, { cache: "no-store" });
      const data = (await response.json().catch(() => ({}))) as { ids?: string[]; total?: number; error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not list cases");
      }
      return { ids: data.ids ?? [], total: data.total ?? 0 };
    },
    [productId],
  );

  const folderGroups = useMemo(() => {
    const folders = orderFolderNames(
      (facets?.folders ?? []).map((folder) => folder.name),
      folderOrder,
    ).map((name) => {
      const key = name.toLowerCase();
      return {
        name,
        key,
        count: facets?.folders.find((folder) => folder.name === name)?.count ?? 0,
        group: groups[key] ?? null,
      };
    });
    return {
      hasFolders: folders.length > 0,
      folders,
      ungrouped: { count: facets?.ungrouped ?? 0, group: groups[UNGROUPED_GROUP] ?? null },
      flat: groups[ALL_GROUP] ?? null,
    };
  }, [facets, groups, folderOrder]);

  const loadedCases = useMemo(() => Object.values(groups).flatMap((group) => group.cases), [groups]);

  const personaOptions = useMemo(
    () => uniquePersonaLabels(facets?.personas ?? [], product?.loginRecipe?.personas.map((entry) => entry.name) ?? []),
    [facets, product],
  );

  return {
    caseQuery,
    setCaseQuery,
    personaFilter,
    setPersonaFilter,
    severityFilter,
    setSeverityFilter,
    categoryFilter,
    setCategoryFilter,
    searching: caseQuery !== debouncedQuery,
    facets,
    folderGroups,
    loadedCases,
    personaOptions,
    categoryOptions: facets?.categories ?? [],
    productFolders: facets?.allFolders ?? [],
    listError,
    reload,
    loadGroup,
    refreshCaseRuns,
    moveRowLocally,
    revealCase,
    fetchCaseIds,
  };
}
