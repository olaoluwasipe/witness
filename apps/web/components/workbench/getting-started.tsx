"use client";

import { useEffect, useState } from "react";
import type { Product } from "./types";

function dismissedKey(productId: string) {
  return `witness:setup-hidden:${productId}`;
}

/** Setup shows (instead of opening the first case) until a case has run, unless hidden. */
export function setupPending(productId: string, facets: { total: number; untested: number }, canEdit: boolean) {
  if (!canEdit || facets.untested < facets.total) {
    return false;
  }
  return typeof window === "undefined" || window.localStorage.getItem(dismissedKey(productId)) !== "1";
}

type Item = { title: string; body: string; done: boolean; optional?: boolean; action?: React.ReactNode };

/**
 * First-run guide for a product: site, optional login, a first case (recorded by clicking,
 * written, or from the sample), and a first run. Shows until a case has run, or until hidden.
 */
export function GettingStarted({
  product,
  caseCount,
  ranCount,
  canEdit,
  canRun,
  canManage,
  busy,
  onRecord,
  onWrite,
  onRunAll,
  fallback,
}: {
  product: Product;
  caseCount: number;
  ranCount: number;
  canEdit: boolean;
  canRun: boolean;
  canManage: boolean;
  busy: boolean;
  onRecord: () => void;
  onWrite: () => void;
  onRunAll: () => void;
  /** What shows once setup is done or hidden. */
  fallback: React.ReactNode;
}) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    setHidden(window.localStorage.getItem(dismissedKey(product.id)) === "1");
  }, [product.id]);

  const logins = product.loginRecipe?.personas.length ?? 0;
  const complete = caseCount > 0 && ranCount > 0;
  if (hidden || complete || !canEdit) {
    return <>{fallback}</>;
  }

  const button = "rounded-md px-2.5 py-1 text-xs disabled:opacity-40";
  const items: Item[] = [
    {
      title: "Site",
      body: `Witness opens ${product.baseUrl}.${canManage ? " Change it under Base URL in the header." : ""}`,
      done: true,
    },
    {
      title: "Sign-in",
      body:
        logins > 0
          ? `${logins} saved login${logins === 1 ? "" : "s"}. Pick one when recording or in a case.`
          : "Skip if the pages you test are public. Otherwise add a login under Login in the header.",
      done: logins > 0,
      optional: true,
    },
    {
      title: "First case",
      body:
        caseCount > 0
          ? `${caseCount} case${caseCount === 1 ? "" : "s"} saved.`
          : "Click through the flow you care about and Witness writes the steps, or write them yourself.",
      done: caseCount > 0,
      action:
        caseCount > 0 ? null : (
          <div className="mt-2 flex flex-wrap gap-2">
            {canRun ? (
              <button type="button" disabled={busy} onClick={onRecord} className={`${button} bg-zinc-100 font-medium text-zinc-950`}>
                Record by clicking
              </button>
            ) : null}
            <button type="button" disabled={busy} onClick={onWrite} className={`${button} text-zinc-300 hover:text-white`}>
              Write a case
            </button>
          </div>
        ),
    },
    {
      title: "First run",
      body: "Run your cases and watch the browser live; each run keeps a video, steps, and errors.",
      done: ranCount > 0,
      action:
        caseCount > 0 && canRun ? (
          <div className="mt-2">
            <button type="button" disabled={busy} onClick={onRunAll} className={`${button} bg-zinc-100 font-medium text-zinc-950`}>
              Run all cases
            </button>
          </div>
        ) : null,
    },
  ];
  const next = items.findIndex((item) => !item.done && !item.optional);

  return (
    <div className="mx-auto mt-6 max-w-lg">
      <div className="flex items-baseline gap-3">
        <h2 className="text-sm font-medium text-zinc-100">Set up {product.name}</h2>
        <button
          type="button"
          onClick={() => {
            window.localStorage.setItem(dismissedKey(product.id), "1");
            setHidden(true);
          }}
          className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-300"
        >
          Hide
        </button>
      </div>
      <p className="mt-1 text-xs text-zinc-500">A few minutes from here to a passing run with video.</p>
      <ol className="mt-4 flex flex-col gap-2">
        {items.map((item, index) => (
          <li
            key={item.title}
            className={`rounded-md border p-3 ${index === next ? "border-zinc-600 bg-zinc-900" : "border-zinc-800"}`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${
                  item.done ? "bg-emerald-500/20 text-emerald-300" : "border border-zinc-700 text-zinc-500"
                }`}
              >
                {item.done ? "✓" : index + 1}
              </span>
              <span className={`text-xs font-medium ${item.done ? "text-zinc-400" : "text-zinc-100"}`}>{item.title}</span>
              {item.optional && !item.done ? <span className="text-[10px] text-zinc-500">optional</span> : null}
            </div>
            <p className="mt-1 pl-6 text-[11px] leading-snug text-zinc-500">{item.body}</p>
            {item.action && index === next ? <div className="pl-6">{item.action}</div> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
