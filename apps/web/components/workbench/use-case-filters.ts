import { useMemo, useState } from "react";
import { caseFolderName, casePersonaLabel, isUntested, orderFolderNames, uniqueCategoryLabels, uniqueFolderNames, uniquePersonaLabels } from "./helpers";
import type { Product, ProductCase } from "./types";

/** Explorer search and filters, the folder grouping they produce, and the filter options. */
export function useCaseFilters(product: Product | null, folderOrder: string[]) {
  const [caseQuery, setCaseQuery] = useState("");
  const [personaFilter, setPersonaFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const visibleCases = useMemo(() => {
    if (!product) {
      return [];
    }
    const query = caseQuery.trim().toLowerCase();
    const persona = personaFilter.trim().toLowerCase();
    const severity = severityFilter.trim().toLowerCase();
    const category = categoryFilter.trim().toLowerCase();
    return product.cases.filter((item) => {
      if (persona && casePersonaLabel(item).toLowerCase() !== persona) {
        return false;
      }
      if (severity && (item.prompt.when.severity ?? "") !== severity) {
        return false;
      }
      if (category && (item.prompt.when.category ?? "").trim().toLowerCase() !== category) {
        return false;
      }
      if (!query) {
        return true;
      }
      return (
        item.title.toLowerCase().includes(query) ||
        item.sourceEnglish.toLowerCase().includes(query) ||
        caseFolderName(item).toLowerCase().includes(query) ||
        (item.prompt.when.severity ?? "").includes(query) ||
        (item.prompt.when.category ?? "").toLowerCase().includes(query)
      );
    });
  }, [product, caseQuery, personaFilter, severityFilter, categoryFilter]);

  const folderGroups = useMemo(() => {
    const named = new Map<string, ProductCase[]>();
    const ungrouped: ProductCase[] = [];
    for (const item of visibleCases) {
      const folder = caseFolderName(item);
      if (!folder) {
        ungrouped.push(item);
        continue;
      }
      const key = folder.toLowerCase();
      const current = named.get(key);
      if (current) {
        current.push(item);
      } else {
        named.set(key, [item]);
      }
    }
    const folders = orderFolderNames(uniqueFolderNames(visibleCases), folderOrder).map((name) => ({
      name,
      cases: named.get(name.toLowerCase()) ?? [],
    }));
    return {
      hasFolders: folders.length > 0,
      folders,
      ungrouped,
    };
  }, [visibleCases, folderOrder]);

  const personaOptions = useMemo(
    () => uniquePersonaLabels(product?.cases ?? [], product?.loginRecipe?.personas.map((entry) => entry.name) ?? []),
    [product],
  );
  const categoryOptions = useMemo(() => uniqueCategoryLabels(product?.cases ?? []), [product]);

  const productFolders = useMemo(() => uniqueFolderNames(product?.cases ?? []), [product]);
  const untestedCases = useMemo(
    () => (product?.cases ?? []).filter(isUntested),
    [product],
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
    visibleCases,
    folderGroups,
    personaOptions,
    categoryOptions,
    productFolders,
    untestedCases,
  };
}
