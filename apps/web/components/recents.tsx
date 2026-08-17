"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { rememberProduct } from "@/lib/recents";

type ProductRow = {
  id: string;
  name: string;
  baseUrl: string;
  caseCount: number;
  updatedAt: string;
};

export function Recents() {
  const router = useRouter();
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<string[]>([]);

  useEffect(() => {
    void fetch("/api/targets")
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Could not load products");
        }
        const data = (await response.json()) as { targets: ProductRow[] };
        setProducts(data.targets);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Load failed");
      });
    const stored = window.localStorage.getItem("witnessai.recent-product-ids");
    if (stored) {
      try {
        setOrder(JSON.parse(stored) as string[]);
      } catch {
        setOrder([]);
      }
    }
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matched = needle
      ? products.filter(
          (product) =>
            product.name.toLowerCase().includes(needle) ||
            product.baseUrl.toLowerCase().includes(needle),
        )
      : products;
    return [...matched].sort((a, b) => {
      const ai = order.indexOf(a.id);
      const bi = order.indexOf(b.id);
      if (ai === -1 && bi === -1) {
        return b.updatedAt.localeCompare(a.updatedAt);
      }
      if (ai === -1) {
        return 1;
      }
      if (bi === -1) {
        return -1;
      }
      return ai - bi;
    });
  }, [products, query, order]);

  function openProduct(id: string) {
    rememberProduct(id);
    router.push(`/products/${id}`);
  }

  async function addProduct() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/targets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, baseUrl }),
      });
      const data = (await response.json()) as { id?: string; error?: string };
      if (!response.ok || !data.id) {
        throw new Error(data.error ?? "Could not add product");
      }
      rememberProduct(data.id);
      router.push(`/products/${data.id}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not add product");
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      <header className="flex h-10 shrink-0 items-center border-b border-zinc-800 bg-zinc-900 px-4">
        <span className="text-sm font-medium text-zinc-100">WitnessAI</span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid max-w-5xl gap-10 px-8 py-12 lg:grid-cols-[1.2fr_0.8fr]">
          <section>
            <h1 className="text-xl font-medium text-zinc-100">Open a product</h1>
            <p className="mt-1 text-sm text-zinc-500">
              Recent products you have tested. Search by name or URL.
            </p>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products"
              className="mt-5 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-zinc-500"
            />
            {error ? (
              <p className="mt-3 text-xs text-red-400" role="alert">
                {error}
              </p>
            ) : null}
            <ul className="mt-4 divide-y divide-zinc-800 border-t border-zinc-800">
              {filtered.length === 0 ? (
                <li className="py-6 text-sm text-zinc-500">No products match.</li>
              ) : (
                filtered.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      onClick={() => openProduct(product.id)}
                      className="flex w-full items-start justify-between gap-4 py-3 text-left hover:bg-zinc-900/80"
                    >
                      <span>
                        <span className="block text-sm text-zinc-100">{product.name}</span>
                        <span className="mt-0.5 block font-mono text-xs text-zinc-500">
                          {product.baseUrl}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-zinc-500">
                        {product.caseCount}{" "}
                        {product.caseCount === 1 ? "case" : "cases"}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>
          <section>
            <h2 className="text-sm font-medium text-zinc-100">Start</h2>
            <p className="mt-1 text-xs text-zinc-500">
              Add a product — any web app with a base URL.
            </p>
            <form
              className="mt-5 flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void addProduct();
              }}
            >
              <label className="flex flex-col gap-1 text-xs text-zinc-500">
                Name
                <input
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Acme web"
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-zinc-500">
                Base URL
                <input
                  required
                  value={baseUrl}
                  onChange={(event) => setBaseUrl(event.target.value)}
                  placeholder="https://app.example.com"
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="self-start rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
              >
                {busy ? "Adding…" : "Add product"}
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
