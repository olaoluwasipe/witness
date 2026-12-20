"use client";

import { useEffect, useRef, useState } from "react";
import { RUN_FILE_DAYS, DEVICE_PRESETS, VIEWPORT_KINDS, customViewportItem, parseViewportCatalog, viewportSlug, type RedactedLoginCatalog, type ViewportCatalog, type ViewportItem, type ViewportKind } from "@witnessai/schema";
import type { Product } from "./types";
import { useExclusiveOpen } from "@/components/use-exclusive-open";

export function CursorToggle({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const on = Boolean(product.showCursor);
  const [saving, setSaving] = useState(false);

  async function toggle() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showCursor: !on }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not update cursor");
      }
      onSaved(data);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not update cursor");
    } finally {
      setSaving(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy || saving}
      onClick={() => void toggle()}
      className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
    >
      Cursor
      <span className={`setting-value ml-2 ${on ? "text-emerald-400" : "text-zinc-500"}`}>{on ? "On" : "Off"}</span>
    </button>
  );
}

/**
 * How long finished runs keep their videos and screenshots (admins). A case's newest runs keep
 * theirs regardless; statuses, steps, and history stay either way.
 */
export function RunFilesSetting({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [saving, setSaving] = useState(false);
  const value = product.keepRunFilesDays === undefined ? 30 : product.keepRunFilesDays;

  async function save(next: number | null) {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepRunFilesDays: next }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save");
      }
      onSaved(data);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <label
      className="flex items-center justify-between gap-3 rounded-md px-3 py-1 text-xs text-zinc-400"
      title="Older runs lose their video and screenshots; each case's 5 newest runs keep theirs. Results and history stay."
    >
      Keep run videos
      <select
        value={value === null ? "forever" : String(value)}
        disabled={busy || saving}
        onChange={(event) => void save(event.target.value === "forever" ? null : Number(event.target.value))}
        className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs text-zinc-200 disabled:opacity-40"
      >
        {RUN_FILE_DAYS.map((days) => (
          <option key={days} value={days}>
            {days === 365 ? "1 year" : `${days} days`}
          </option>
        ))}
        <option value="forever">Forever</option>
      </select>
    </label>
  );
}

export function uniqueViewportSlug(name: string, items: ViewportItem[]) {
  const base = viewportSlug(name);
  const used = new Set(items.map((item) => item.slug.toLowerCase()));
  if (!used.has(base)) {
    return base;
  }
  let n = 2;
  while (used.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

export function ViewportPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const catalog = parseViewportCatalog(product.viewport);
  const active = catalog.items.find((item) => item.slug === catalog.active) ?? catalog.items[0];
  const [open, setOpen] = useExclusiveOpen("settings");
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [customName, setCustomName] = useState("");
  const [customWidth, setCustomWidth] = useState("390");
  const [customHeight, setCustomHeight] = useState("844");
  const [customKind, setCustomKind] = useState<ViewportKind>("phone");

  async function saveCatalog(next: ViewportCatalog) {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewport: next }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save viewport");
      }
      onSaved(data);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save viewport");
    } finally {
      setSaving(false);
    }
  }

  function setActive(slug: string) {
    void saveCatalog({ ...catalog, active: slug });
  }

  function addItem(item: ViewportItem) {
    if (catalog.items.some((entry) => entry.slug.toLowerCase() === item.slug.toLowerCase())) {
      void saveCatalog({ ...catalog, active: item.slug });
      return;
    }
    const next = { ...item, slug: uniqueViewportSlug(item.slug || item.name, catalog.items) };
    void saveCatalog({ active: next.slug, items: [...catalog.items, next] });
  }

  function removeItem(slug: string) {
    if (catalog.items.length <= 1) {
      return;
    }
    const items = catalog.items.filter((item) => item.slug !== slug);
    const activeSlug = catalog.active === slug ? items[0].slug : catalog.active;
    void saveCatalog({ active: activeSlug, items });
  }

  function addCustom() {
    const width = Number(customWidth);
    const height = Number(customHeight);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      onError("Custom viewport needs a width and height");
      return;
    }
    const name = customName.trim() || `${width}×${height}`;
    const item = customViewportItem(name, width, height, customKind);
    addItem({ ...item, slug: uniqueViewportSlug(item.slug, catalog.items) });
    setCustomName("");
  }

  const filter = query.trim().toLowerCase();
  const savedSlugs = new Set(catalog.items.map((item) => item.slug.toLowerCase()));
  const available = DEVICE_PRESETS.filter((item) => {
    if (savedSlugs.has(item.slug.toLowerCase())) {
      return false;
    }
    if (!filter) {
      return true;
    }
    return `${item.name} ${item.slug} ${item.group} ${item.width}x${item.height}`.toLowerCase().includes(filter);
  });

  const fieldClass =
    "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500";

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy || saving}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Viewport
        <span className="setting-value ml-2 text-zinc-200">{active?.name ?? "Desktop"}</span>
      </button>
      {open ? (
        <div className="absolute right-0 z-20 mt-2 whitespace-normal w-[26rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl">
          <p className="mb-2 text-[11px] text-zinc-500">
            Active size is the default. A case Viewport field can pick another saved device.
          </p>
          <div className="mb-3 flex flex-col gap-1">
            {catalog.items.map((item) => (
              <div key={item.slug} className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setActive(item.slug)}
                  className={`min-w-0 flex-1 rounded-md px-2 py-1 text-left text-[11px] ${
                    item.slug === catalog.active ? "bg-zinc-100 text-zinc-900" : "bg-zinc-800 text-zinc-300"
                  }`}
                >
                  {item.name}
                  <span className="ml-2 text-zinc-500">
                    {item.width}×{item.height}
                  </span>
                </button>
                {catalog.items.length > 1 ? (
                  <button
                    type="button"
                    disabled={saving}
                    aria-label={`Remove ${item.name}`}
                    onClick={() => removeItem(item.slug)}
                    className="px-1 text-[11px] text-zinc-500 hover:text-red-300"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <label className="mb-2 flex flex-col gap-1">
            <span className="text-[11px] text-zinc-500">Add from catalog</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="iPhone 13, iPad, Z Fold…"
              className={fieldClass}
            />
          </label>
          <div className="mb-3 max-h-36 overflow-auto">
            {available.slice(0, 12).map((item) => (
              <button
                key={item.slug}
                type="button"
                disabled={saving}
                onClick={() => {
                  addItem(item);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[11px] text-zinc-300 hover:bg-zinc-800"
              >
                <span>{item.name}</span>
                <span className="text-zinc-600">
                  {item.width}×{item.height}
                </span>
              </button>
            ))}
            {available.length === 0 ? (
              <p className="px-2 py-1 text-[11px] text-zinc-600">No matching devices</p>
            ) : null}
          </div>
          <div className="grid grid-cols-[1fr_4.5rem_4.5rem_5.5rem_auto] items-end gap-1">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">Custom</span>
              <input
                value={customName}
                onChange={(event) => setCustomName(event.target.value)}
                placeholder="Kiosk"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">W</span>
              <input
                value={customWidth}
                onChange={(event) => setCustomWidth(event.target.value)}
                inputMode="numeric"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">H</span>
              <input
                value={customHeight}
                onChange={(event) => setCustomHeight(event.target.value)}
                inputMode="numeric"
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] text-zinc-500">Kind</span>
              <select
                value={customKind}
                onChange={(event) => setCustomKind(event.target.value as ViewportKind)}
                className={fieldClass}
              >
                {VIEWPORT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={saving}
              onClick={addCustom}
              className="rounded-md bg-zinc-800 px-2 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
            >
              Add
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function BaseUrlPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useExclusiveOpen("settings");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(product.baseUrl);

  useEffect(() => {
    setDraft(product.baseUrl);
  }, [product.id, product.baseUrl]);

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: draft.trim() }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save base URL");
      }
      onSaved(data);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save base URL");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Base URL
      </button>
      {open ? (
        <form
          className="absolute right-0 z-20 mt-2 whitespace-normal w-[22rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="flex flex-col gap-1 text-[11px] text-zinc-500">
            Origin for runs
            <input
              required
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="https://app.example.com"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            />
          </label>
          <p className="mt-2 text-[11px] leading-snug text-zinc-500">
            Saved sessions may not apply on a new host. Clear Login if the origin changed.
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(product.baseUrl);
                setOpen(false);
              }}
              className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !draft.trim()}
              className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-900 disabled:opacity-40"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function loginStatus(catalog: RedactedLoginCatalog | null) {
  const personas = catalog?.personas ?? [];
  if (personas.length === 0) {
    return { label: "Not configured", tone: "text-zinc-500" };
  }
  const sessions = personas.filter((entry) => entry.recipe.storageStateReady).length;
  if (sessions > 0) {
    return {
      label: sessions === 1 ? "Session saved" : `${sessions} sessions`,
      tone: "text-emerald-400",
    };
  }
  if (personas.some((entry) => entry.recipe.hasPassword || entry.recipe.kind === "credentials")) {
    return { label: `${personas.length} login${personas.length === 1 ? "" : "s"}`, tone: "text-amber-300" };
  }
  return { label: "Not configured", tone: "text-zinc-500" };
}

export type LoginDraft = {
  name: string;
  loginUrl: string;
  username: string;
  password: string;
  successSelector: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  hasPassword: boolean;
};

export function draftsFromCatalog(catalog: RedactedLoginCatalog | null): LoginDraft[] {
  return (catalog?.personas ?? []).map((entry) => ({
    name: entry.name,
    loginUrl: entry.recipe.loginUrl ?? "/login",
    username: entry.recipe.username ?? "",
    password: "",
    successSelector: entry.recipe.successSelector ?? "",
    usernameSelector: entry.recipe.usernameSelector ?? "",
    passwordSelector: entry.recipe.passwordSelector ?? "",
    submitSelector: entry.recipe.submitSelector ?? "",
    hasPassword: entry.recipe.hasPassword,
  }));
}

export function LoginPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useExclusiveOpen("topbar");
  const [saving, setSaving] = useState(false);
  const catalog = product.loginRecipe;
  const [drafts, setDrafts] = useState<LoginDraft[]>(() => draftsFromCatalog(catalog));
  const [selected, setSelected] = useState(0);
  const status = loginStatus(catalog);
  const current = drafts[selected];

  useEffect(() => {
    const next = draftsFromCatalog(product.loginRecipe);
    setDrafts(next);
    setSelected((index) => Math.min(index, Math.max(next.length - 1, 0)));
  }, [product.id, product.loginRecipe]);

  function updateCurrent(patch: Partial<LoginDraft>) {
    setDrafts((rows) => rows.map((row, index) => (index === selected ? { ...row, ...patch } : row)));
  }

  async function saveLogin() {
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loginRecipe: {
            personas: drafts
              .filter((draft) => draft.name.trim())
              .map((draft) => ({
                name: draft.name.trim(),
                recipe: {
                  kind: "credentials",
                  loginUrl: draft.loginUrl,
                  username: draft.username,
                  ...(draft.password ? { password: draft.password } : {}),
                  ...(draft.usernameSelector.trim() ? { usernameSelector: draft.usernameSelector.trim() } : {}),
                  ...(draft.passwordSelector.trim() ? { passwordSelector: draft.passwordSelector.trim() } : {}),
                  ...(draft.submitSelector.trim() ? { submitSelector: draft.submitSelector.trim() } : {}),
                  ...(draft.successSelector.trim() ? { successSelector: draft.successSelector.trim() } : {}),
                },
              })),
          },
        }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save login");
      }
      onSaved(data);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save login");
    } finally {
      setSaving(false);
    }
  }

  async function clearLogin() {
    const confirmed = window.confirm("Clear all saved logins and sessions for this product?");
    if (!confirmed) {
      return;
    }
    setSaving(true);
    onError(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loginRecipe: {} }),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not clear login");
      }
      onSaved(data);
      setDrafts([]);
      setSelected(0);
      setOpen(false);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not clear login");
    } finally {
      setSaving(false);
    }
  }

  const fieldClass =
    "w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500";

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Login
        <span className={`setting-value ml-2 ${status.tone}`}>{status.label}</span>
      </button>
      {open ? (
        <form
          className="absolute right-0 z-20 mt-2 whitespace-normal w-[26rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void saveLogin();
          }}
        >
          <p className="mb-2 text-[11px] text-zinc-500">
            Named logins. A case persona picks which session to reuse.
          </p>
          <div className="mb-2 flex flex-wrap gap-1">
            {drafts.map((draft, index) => (
              <button
                key={`${draft.name}-${index}`}
                type="button"
                onClick={() => setSelected(index)}
                className={`rounded-md px-2 py-1 text-[11px] ${
                  index === selected ? "bg-zinc-100 text-zinc-900" : "bg-zinc-800 text-zinc-300"
                }`}
              >
                {draft.name || "untitled"}
              </button>
            ))}
            <button
              type="button"
              className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
              onClick={() => {
                setDrafts((rows) => [
                  ...rows,
                  {
                    name: rows.length === 0 ? "owner" : `persona ${rows.length + 1}`,
                    loginUrl: "/login",
                    username: "",
                    password: "",
                    successSelector: "",
                    usernameSelector: "",
                    passwordSelector: "",
                    submitSelector: "",
                    hasPassword: false,
                  },
                ]);
                setSelected(drafts.length);
              }}
            >
              Add
            </button>
          </div>
          {current ? (
            <div className="max-h-[24rem] overflow-y-auto pr-1">
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Persona name</span>
                <input
                  required
                  value={current.name}
                  onChange={(event) => updateCurrent({ name: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Login URL</span>
                <input
                  required
                  value={current.loginUrl}
                  onChange={(event) => updateCurrent({ loginUrl: event.target.value })}
                  placeholder="/login"
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Username</span>
                <input
                  required
                  value={current.username}
                  onChange={(event) => updateCurrent({ username: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Username field (optional)</span>
                <input
                  value={current.usernameSelector}
                  onChange={(event) => updateCurrent({ usernameSelector: event.target.value })}
                  placeholder="Email, #email"
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Password</span>
                <input
                  type="password"
                  required={!current.hasPassword}
                  value={current.password}
                  onChange={(event) => updateCurrent({ password: event.target.value })}
                  placeholder={current.hasPassword ? "Leave blank to keep current" : "Password"}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Password field (optional)</span>
                <input
                  value={current.passwordSelector}
                  onChange={(event) => updateCurrent({ passwordSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-2 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Sign-in button (optional)</span>
                <input
                  value={current.submitSelector}
                  onChange={(event) => updateCurrent({ submitSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <label className="mb-3 flex flex-col gap-1">
                <span className="text-[11px] text-zinc-500">Success selector (optional)</span>
                <input
                  value={current.successSelector}
                  onChange={(event) => updateCurrent({ successSelector: event.target.value })}
                  className={fieldClass}
                />
              </label>
              <button
                type="button"
                className="mb-3 text-[11px] text-zinc-400 hover:text-red-300"
                onClick={() => {
                  setDrafts((rows) => rows.filter((_, index) => index !== selected));
                  setSelected((index) => Math.max(index - 1, 0));
                }}
              >
                Remove this persona
              </button>
            </div>
          ) : (
            <p className="mb-3 text-[11px] text-zinc-500">Add a persona to save credentials.</p>
          )}
          <div className="flex justify-between gap-2">
            {catalog ? (
              <button
                type="button"
                disabled={saving}
                className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-red-300 disabled:opacity-40"
                onClick={() => void clearLogin()}
              >
                Clear all
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                onClick={() => setOpen(false)}
              >
                Close
              </button>
              <button
                type="submit"
                disabled={saving || drafts.length === 0}
                className="rounded-md bg-zinc-100 px-2 py-1 text-[11px] font-medium text-zinc-900 disabled:opacity-40"
              >
                {saving ? "Saving…" : "Save logins"}
              </button>
            </div>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** Admins: the Slack incoming webhook that gets CI suite results, what to send, and a test. */
export function SlackPanel({
  product,
  busy,
  onSaved,
  onError,
}: {
  product: Product;
  busy: boolean;
  onSaved: (product: Product) => void;
  onError: (message: string | null) => void;
}) {
  const [open, setOpen] = useExclusiveOpen("settings");
  const [saving, setSaving] = useState(false);
  const [webhook, setWebhook] = useState("");
  const [notify, setNotify] = useState<"failures" | "all">(product.slack?.notify ?? "failures");
  const [note, setNote] = useState<string | null>(null);
  const configured = Boolean(product.slack?.configured);

  useEffect(() => {
    setWebhook("");
    setNote(null);
    setNotify(product.slack?.notify ?? "failures");
  }, [product.id, product.slack?.notify]);

  async function patch(body: Record<string, unknown>, done: string) {
    setSaving(true);
    onError(null);
    setNote(null);
    try {
      const response = await fetch(`/api/targets/${product.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as Product & { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not save Slack settings");
      }
      onSaved(data);
      setWebhook("");
      setNote(done);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not save Slack settings");
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setSaving(true);
    onError(null);
    setNote(null);
    try {
      const response = await fetch(`/api/targets/${product.id}/slack-test`, { method: "POST" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not send the test");
      }
      setNote("Test sent. Check the channel.");
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : "Could not send the test");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
      >
        Slack
        <span className={`setting-value ml-1.5 text-[10px] ${configured ? "text-emerald-300" : "text-zinc-600"}`}>
          {configured ? "on" : "off"}
        </span>
      </button>
      {open ? (
        <form
          className="absolute right-0 z-20 mt-2 whitespace-normal w-[22rem] rounded-md border border-zinc-800 bg-zinc-900 p-3 shadow-xl"
          onSubmit={(event) => {
            event.preventDefault();
            void patch(
              webhook.trim() ? { slackWebhook: webhook.trim(), slackNotify: notify } : { slackNotify: notify },
              "Saved.",
            );
          }}
        >
          <p className="text-[11px] leading-snug text-zinc-400">
            Posts CI suite results (the suite-runs API and scripts/witness-suite.sh) to a channel, with a watch
            link and screenshot for each failure. Workbench runs never post.
          </p>
          <label className="mt-3 flex flex-col gap-1 text-[11px] text-zinc-500">
            Incoming webhook URL
            <input
              type="password"
              autoComplete="off"
              value={webhook}
              onChange={(event) => setWebhook(event.target.value)}
              placeholder={configured ? "Saved. Paste a new one to replace it" : "https://hooks.slack.com/services/…"}
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-zinc-500"
            />
          </label>
          <label className="mt-2 flex flex-col gap-1 text-[11px] text-zinc-500">
            Send
            <select
              value={notify}
              onChange={(event) => setNotify(event.target.value as "failures" | "all")}
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-none focus:border-zinc-500"
            >
              <option value="failures">Failures, and the first pass after one</option>
              <option value="all">Every result</option>
            </select>
          </label>
          {note ? <p className="mt-2 text-[11px] text-emerald-300">{note}</p> : null}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving || (!configured && !webhook.trim())}
              className="rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-950 disabled:opacity-40"
            >
              Save
            </button>
            {configured ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void sendTest()}
                  className="rounded-md px-2 py-1 text-xs text-zinc-300 hover:text-white disabled:opacity-40"
                >
                  Send test
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void patch({ slackWebhook: null }, "Slack alerts are off.")}
                  className="ml-auto rounded-md px-2 py-1 text-xs text-zinc-500 hover:text-red-300 disabled:opacity-40"
                >
                  Turn off
                </button>
              </>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

/**
 * Less-used product settings (base URL, Slack, files, cursor, viewport) under one header button,
 * so the header keeps room for the product and case names. Each row keeps its own panel.
 */
export function SettingsMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useExclusiveOpen("topbar");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((value) => !value)}
        className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-100"
      >
        Settings
        <span className="ml-1 text-zinc-600">▾</span>
      </button>
      {/* Hidden rather than unmounted, so a panel's unsaved edits survive closing the menu. */}
      <div
        className={`absolute right-0 z-30 mt-2 whitespace-normal w-56 flex-col rounded-md border border-zinc-800 bg-zinc-950 py-1 shadow-xl ${open ? "flex" : "hidden"} [&>*]:w-full [&>button]:text-left [&>div>button:first-child]:flex [&>div>button:first-child]:w-full [&>div>button:first-child]:justify-between [&>button]:flex [&>button]:justify-between`}
      >
        {children}
      </div>
    </div>
  );
}
