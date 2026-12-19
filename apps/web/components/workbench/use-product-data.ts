import { useCallback, useEffect, useState } from "react";
import { legacyFolderOrderKey, readLegacyFolderOrder } from "./helpers";
import type { Product } from "./types";

/**
 * The product's settings, its explorer folder order, and its uploaded test files. Its cases are
 * paged separately (use-case-list.ts).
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
    testFiles,
    setTestFiles,
    loadTestFiles,
  };
}
