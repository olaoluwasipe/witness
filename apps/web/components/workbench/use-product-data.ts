import { useCallback, useEffect, useState } from "react";
import { legacyFolderOrderKey, readLegacyFolderOrder } from "./helpers";
import type { Product, RunSummary } from "./types";

/**
 * The product, its explorer folder order, and its uploaded test files, plus targeted refreshes.
 * Loading is left to the caller so it can pick the first case once the product arrives.
 */
export function useProductData(productId: string) {
  const [product, setProduct] = useState<Product | null>(null);
  const [folderOrder, setFolderOrder] = useState<string[]>([]);
  const [testFiles, setTestFiles] = useState<string[]>([]);

  useEffect(() => {
    setFolderOrder([]);
  }, [productId]);

  const saveFolderOrder = useCallback(
    async (order: string[]) => {
      const response = await fetch(`/api/targets/${productId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderOrder: order }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "Could not save the folder order");
      }
    },
    [productId],
  );

  const loadProduct = useCallback(async () => {
    const response = await fetch(`/api/targets/${productId}`, { cache: "no-store" });
    if (response.status === 404) {
      throw new Error("Product not found");
    }
    if (!response.ok) {
      throw new Error("Could not load product");
    }
    const data = (await response.json()) as Product;
    setProduct(data);
    let order = data.folderOrder ?? [];
    // One-time move of an order this browser kept locally, if the product has none yet. The
    // local copy stays until the save lands, so a load that races the save still uses it.
    const legacy = readLegacyFolderOrder(productId);
    if (legacy.length > 0) {
      if (order.length === 0 && data.canEdit) {
        order = legacy;
        void saveFolderOrder(legacy)
          .then(() => window.localStorage.removeItem(legacyFolderOrderKey(productId)))
          .catch(() => undefined);
      } else {
        window.localStorage.removeItem(legacyFolderOrderKey(productId));
      }
    }
    setFolderOrder(order);
    return data;
  }, [productId, saveFolderOrder]);

  /**
   * Refresh run summaries for a few cases (run dots, run lists, batch progress) without
   * reloading every case's prompt. Falls back to nothing on error; the next refresh catches up.
   */
  const refreshCaseRuns = useCallback(
    async (caseIds: string[]) => {
      const ids = [...new Set(caseIds)].slice(0, 100);
      if (ids.length === 0) {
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
      setProduct((current) =>
        current
          ? {
              ...current,
              cases: current.cases.map((item) => {
                const runs = runsByCase.get(item.id);
                return runs ? { ...item, runs } : item;
              }),
            }
          : current,
      );
    },
    [productId],
  );

  const loadTestFiles = useCallback(async () => {
    const response = await fetch(`/api/targets/${productId}/files`, { cache: "no-store" });
    if (!response.ok) {
      return;
    }
    const data = (await response.json()) as { files?: { name: string }[] };
    setTestFiles((data.files ?? []).map((item) => item.name).filter(Boolean));
  }, [productId]);

  return {
    product,
    setProduct,
    folderOrder,
    setFolderOrder,
    saveFolderOrder,
    loadProduct,
    refreshCaseRuns,
    testFiles,
    setTestFiles,
    loadTestFiles,
  };
}
