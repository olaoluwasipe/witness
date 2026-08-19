"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { rememberProduct } from "@/lib/recents";
import { UserMenu } from "@/components/user-menu";

type ProductRow = {
  id: string;
  name: string;
  baseUrl: string;
  caseCount: number;
  updatedAt: string;
};

type WorkspaceRow = { id: string; name: string; role: string };

export function Recents({ clerk }: { clerk: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceRow | null>(null);
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("https://");
  const [newWorkspace, setNewWorkspace] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const canManage = workspace?.role === "owner" || workspace?.role === "admin";

  async function load() {
    const [targetsRes, workspaceRes] = await Promise.all([
      fetch("/api/targets", { cache: "no-store" }),
      fetch("/api/workspace", { cache: "no-store" }),
    ]);
    if (!targetsRes.ok) {
      throw new Error("Could not load products");
    }
    const targetData = (await targetsRes.json()) as {
      targets: ProductRow[];
      workspace?: WorkspaceRow;
    };
    setProducts(targetData.targets);
    if (workspaceRes.ok) {
      const data = (await workspaceRes.json()) as { workspace: WorkspaceRow; workspaces: WorkspaceRow[] };
      setWorkspace(data.workspace);
      setWorkspaces(data.workspaces);
    } else if (targetData.workspace) {
      setWorkspace(targetData.workspace);
    }
  }

  useEffect(() => {
    const requested = searchParams.get("workspace");
    void (async () => {
      try {
        if (requested) {
          const switched = await fetch("/api/workspace", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: requested }),
          });
          if (!switched.ok) {
            throw new Error("Could not switch workspace");
          }
          router.replace("/");
        }
        await load();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Load failed");
      }
    })();
    const stored = window.localStorage.getItem("witnessai.recent-product-ids");
    if (stored) {
      try {
        setOrder(JSON.parse(stored) as string[]);
      } catch {
        setOrder([]);
      }
    }
  }, [router, searchParams]);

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

  async function onSwitch(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/workspace", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) {
        throw new Error("Could not switch workspace");
      }
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not switch workspace");
    } finally {
      setBusy(false);
    }
  }

  async function onCreateWorkspace() {
    if (!newWorkspace.trim()) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newWorkspace.trim() }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not create workspace");
      }
      setNewWorkspace("");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create workspace");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-4">
        <span className="text-sm font-medium text-zinc-100">WitnessAI</span>
        <UserMenu clerk={clerk} />
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid max-w-5xl gap-10 px-8 py-12 lg:grid-cols-[1.2fr_0.8fr]">
          <section>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-xl font-medium text-zinc-100">Open a product</h1>
                <p className="mt-1 text-sm text-zinc-500">
                  Recent products you have tested. Search by name or URL.
                </p>
              </div>
              {workspaces.length > 0 ? (
                <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
                  Workspace
                  <select
                    value={workspace?.id ?? ""}
                    disabled={busy}
                    onChange={(event) => void onSwitch(event.target.value)}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100"
                  >
                    {workspaces.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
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
                        {product.caseCount} {product.caseCount === 1 ? "case" : "cases"}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </section>
          <section>
            <h2 className="text-sm font-medium text-zinc-100">Start</h2>
            {canManage ? (
              <>
                <p className="mt-1 text-xs text-zinc-500">Add a product — any web app with a base URL.</p>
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
              </>
            ) : (
              <p className="mt-1 text-xs text-zinc-500">Ask an admin to add a product in this workspace.</p>
            )}
            <form
              className="mt-8 flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void onCreateWorkspace();
              }}
            >
              <span className="text-xs text-zinc-500">New workspace</span>
              <input
                value={newWorkspace}
                onChange={(event) => setNewWorkspace(event.target.value)}
                placeholder="QA team"
                className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
              />
              <button
                type="submit"
                disabled={busy || !newWorkspace.trim()}
                className="self-start text-[11px] text-zinc-400 hover:text-zinc-200 disabled:opacity-40"
              >
                Create workspace
              </button>
            </form>
            <Link href="/settings/members" className="mt-6 inline-block text-[11px] text-zinc-400 hover:text-zinc-200">
              Workspace members
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
