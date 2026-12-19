import type { Locator, Page } from "playwright";
import {
  rankLocatorSuggestions,
  targetKindDef,
  type LocatorCandidate,
  type LocatorSuggestion,
  type TargetKind,
} from "@witnessai/schema";

/** A target that was not on the page, with the closest visible controls for "Did you mean…". */
export class LocatorNotFoundError extends Error {
  constructor(
    message: string,
    readonly suggestions: LocatorSuggestion[],
  ) {
    super(message);
    this.name = "LocatorNotFoundError";
  }
}

const CANDIDATE_LIMIT = 400;

/**
 * Runs in the page. Kept as plain JavaScript text: compilers (tsx/esbuild) wrap named inner
 * functions in a `__name` helper that does not exist inside the browser.
 */
const COLLECT_CANDIDATES = String.raw`(limit) => {
  const out = [];
  const visible = (el) => {
    const box = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (!box || box.width === 0 || box.height === 0) return false;
    const style = window.getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) !== 0;
  };
  const text = (value) => (value || "").replace(/\s+/g, " ").trim();
  const kindOf = (el) => {
    const role = el.getAttribute("role");
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (role === "button" || el.tagName === "BUTTON" || (el.tagName === "INPUT" && (type === "submit" || type === "button"))) return "button";
    if (role === "link" || el.tagName === "A") return "link";
    if (role === "menuitem") return "menuitem";
    if (role === "tab") return "tab";
    if (el.tagName === "SELECT" || role === "combobox" || role === "listbox") return "select";
    if (type === "checkbox" || type === "radio" || role === "checkbox") return "checkbox";
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || role === "textbox") return "textbox";
    if (el.tagName === "LABEL") return "label";
    return "text";
  };
  const nameOf = (el) => {
    const labelled = el.getAttribute("aria-labelledby");
    const fromIds = labelled
      ? labelled.split(/\s+/).map((id) => text(document.getElementById(id) && document.getElementById(id).textContent)).join(" ")
      : "";
    const labels = el.labels;
    const fromLabel = labels && labels.length > 0 ? text(labels[0].textContent) : "";
    const type = (el.getAttribute("type") || "").toLowerCase();
    return text(
      el.getAttribute("aria-label") ||
        fromIds ||
        fromLabel ||
        el.getAttribute("placeholder") ||
        (el.tagName === "INPUT" && (type === "submit" || type === "button") ? el.value : "") ||
        el.innerText ||
        el.getAttribute("title") ||
        el.getAttribute("data-testid"),
    );
  };
  const selector = [
    "button", "a[href]", "input:not([type=hidden])", "textarea", "select", "label", "summary",
    "[role=button]", "[role=link]", "[role=menuitem]", "[role=tab]", "[role=checkbox]", "[role=combobox]",
    "[role=textbox]", "[data-testid]", "h1", "h2", "h3", "h4", "th", "legend",
  ].join(",");
  for (const el of Array.from(document.querySelectorAll(selector))) {
    if (out.length >= limit) break;
    if (!visible(el)) continue;
    const name = nameOf(el);
    if (name) out.push({ name, kind: kindOf(el) });
  }
  return out;
}`;

/** Visible controls and labels on the page with a name a step could use as its target. */
export async function visibleTargetCandidates(page: Page): Promise<LocatorCandidate[]> {
  return page
    .evaluate(`(${COLLECT_CANDIDATES})(${CANDIDATE_LIMIT})`)
    .then((rows) => rows as LocatorCandidate[])
    .catch(() => []);
}

export const DEFAULT_SELECTOR_PREFERENCE = [
  "data-testid",
  "data-test",
  "data-help",
  "aria",
  "text",
];

export type LocateMode = "click" | "fill" | "any";

export type ResolvedLocator = {
  locator: Locator;
  selector: string;
  candidates: string[];
};

type Attempt = { name: string; locator: Locator };

export async function resolveLocator(
  page: Page,
  target: string,
  preference: string[],
  mode: LocateMode = "any",
  kind: TargetKind = "any",
  options: { timeoutMs?: number } = {},
): Promise<ResolvedLocator> {
  const label = target.trim();
  if (!label) {
    throw new Error("Step is missing a target");
  }

  const attempts = buildAttempts(page, label, preference, mode, kind);
  const candidates = attempts.map((attempt) => attempt.name);

  for (const attempt of attempts) {
    const locator = attempt.locator.first();
    if (await locator.isVisible().catch(() => false)) {
      return finish({ locator, selector: attempt.name, candidates }, kind);
    }
  }

  const [first, ...rest] = attempts;
  if (!first) {
    throw new Error(`Could not find "${label}"`);
  }

  const combined = rest.reduce(
    (current, attempt) => current.or(attempt.locator),
    first.locator,
  );

  try {
    await combined.first().waitFor({ state: "visible", timeout: options.timeoutMs ?? 8_000 });
  } catch {
    const suggestions = rankLocatorSuggestions(label, await visibleTargetCandidates(page), {
      wanted: mode === "fill" || ["textbox", "select"].includes(kind) ? "fill" : mode === "click" ? "click" : "any",
    });
    const hint = suggestions.length > 0 ? ` Did you mean ${suggestions.map((item) => `"${item.target}"`).join(", ")}?` : "";
    throw new LocatorNotFoundError(`Could not find "${label}". Tried ${candidates.join(", ")}.${hint}`, suggestions);
  }

  for (const attempt of attempts) {
    const locator = attempt.locator.first();
    if (await locator.isVisible().catch(() => false)) {
      return finish({ locator, selector: attempt.name, candidates }, kind);
    }
  }

  return finish(
    {
      locator: combined.first(),
      selector: candidates[0] ?? label,
      candidates,
    },
    kind,
  );
}

function finish(found: ResolvedLocator, kind: TargetKind): ResolvedLocator {
  return { ...found, locator: applyRelative(found.locator, kind) };
}

function applyRelative(locator: Locator, kind: TargetKind): Locator {
  const relative = targetKindDef(kind).relative;
  if (relative === "parent") {
    return locator.locator("xpath=..");
  }
  if (relative === "child") {
    return locator.locator(":scope > *").first();
  }
  return locator;
}

function lookupKind(kind: TargetKind, mode: LocateMode): TargetKind {
  if (targetKindDef(kind).relative) {
    return "any";
  }
  if (kind !== "any") {
    return kind;
  }
  return mode === "fill" ? "textbox" : "any";
}

function buildAttempts(
  page: Page,
  target: string,
  preference: string[],
  mode: LocateMode,
  kind: TargetKind,
): Attempt[] {
  const resolved = lookupKind(kind, mode);
  const order = preference.length > 0 ? preference : DEFAULT_SELECTOR_PREFERENCE;
  const attempts: Attempt[] = [];

  if (looksLikeSelector(target)) {
    attempts.push({ name: target, locator: page.locator(target) });
  }

  if (resolved === "text") {
    attempts.push({
      name: `getByText(${target})`,
      locator: page.getByText(target, { exact: false }),
    });
    return attempts;
  }

  if (resolved === "placeholder") {
    attempts.push({
      name: `getByPlaceholder(${target})`,
      locator: page.getByPlaceholder(target, { exact: false }),
    });
    return attempts;
  }

  for (const key of order) {
    switch (key) {
      case "data-testid":
        attempts.push({
          name: `[data-testid="${target}"]`,
          locator: narrow(page, page.getByTestId(target), resolved),
        });
        break;
      case "data-test":
        attempts.push({
          name: `[data-test="${escapeAttr(target)}"]`,
          locator: narrow(page, page.locator(`[data-test="${escapeAttr(target)}"]`), resolved),
        });
        break;
      case "data-help":
        attempts.push({
          name: `[data-help="${escapeAttr(target)}"]`,
          locator: narrow(page, page.locator(`[data-help="${escapeAttr(target)}"]`), resolved),
        });
        break;
      case "aria":
        attempts.push(...ariaAttempts(page, target, resolved, mode));
        break;
      case "text":
        if (resolved === "any") {
          attempts.push({
            name: `getByText(${target})`,
            locator: page.getByText(target, { exact: false }),
          });
        }
        break;
      default:
        break;
    }
  }

  return attempts;
}

function ariaAttempts(page: Page, target: string, kind: TargetKind, mode: LocateMode): Attempt[] {
  const def = targetKindDef(kind);
  if (kind === "any" || def.relative) {
    return mixedAriaAttempts(page, target, mode);
  }

  const attempts: Attempt[] = [];
  if (def.labeled) {
    attempts.push({
      name: `getByLabel(${target})`,
      locator: page.getByLabel(target, { exact: false }),
    });
  }
  if (def.placeholder) {
    attempts.push({
      name: `getByPlaceholder(${target})`,
      locator: page.getByPlaceholder(target, { exact: false }),
    });
  }
  if (def.alt) {
    attempts.push({
      name: `getByAltText(${target})`,
      locator: page.getByAltText(target, { exact: false }),
    });
  }
  for (const role of def.roles ?? []) {
    const options: { name: string; exact: boolean; level?: number } = {
      name: target,
      exact: false,
    };
    if (def.headingLevel) {
      options.level = def.headingLevel;
    }
    attempts.push({
      name: def.headingLevel
        ? `getByRole(${role}[level=${def.headingLevel}], ${target})`
        : `getByRole(${role}, ${target})`,
      locator: page.getByRole(role as Parameters<Page["getByRole"]>[0], options),
    });
  }
  if (def.css && !def.labeled) {
    attempts.push({
      name: `${def.css}:has-text(${target})`,
      locator: page.locator(def.css).filter({ hasText: target }),
    });
  }
  attempts.push(...idAttempts(page, target));
  return attempts;
}

function mixedAriaAttempts(page: Page, target: string, mode: LocateMode): Attempt[] {
  const attempts: Attempt[] = [
    {
      name: `getByLabel(${target})`,
      locator: page.getByLabel(target, { exact: false }),
    },
    ...idAttempts(page, target),
  ];
  if (mode === "fill" || mode === "any") {
    attempts.push(
      {
        name: `getByPlaceholder(${target})`,
        locator: page.getByPlaceholder(target, { exact: false }),
      },
      {
        name: `getByRole(textbox, ${target})`,
        locator: page.getByRole("textbox", { name: target, exact: false }),
      },
      {
        name: `getByRole(combobox, ${target})`,
        locator: page.getByRole("combobox", { name: target, exact: false }),
      },
    );
  }
  if (mode === "click" || mode === "any") {
    attempts.push(
      {
        name: `getByRole(button, ${target})`,
        locator: page.getByRole("button", { name: target, exact: false }),
      },
      {
        name: `getByRole(link, ${target})`,
        locator: page.getByRole("link", { name: target, exact: false }),
      },
      {
        name: `getByRole(menuitem, ${target})`,
        locator: page.getByRole("menuitem", { name: target, exact: false }),
      },
    );
  }
  return attempts;
}

function idAttempts(page: Page, target: string): Attempt[] {
  const id = escapeAttr(target);
  const attempts: Attempt[] = [
    {
      name: `[id="${target}" i]`,
      locator: page.locator(`[id="${id}" i]`),
    },
    {
      name: `[name="${target}" i]`,
      locator: page.locator(`[name="${id}" i]`),
    },
  ];
  if (!/\s/.test(target) && /^[A-Za-z_][\w:-]*$/.test(target)) {
    attempts.unshift({
      name: `#${target}`,
      locator: page.locator(`#${target}`),
    });
  }
  return attempts;
}

function narrow(page: Page, locator: Locator, kind: TargetKind): Locator {
  const css = targetKindDef(kind).css;
  if (!css) {
    return locator;
  }
  return locator.and(page.locator(css));
}

function looksLikeSelector(target: string) {
  return /^[#.\[*]/.test(target) || target.includes(">>") || /^\/\//.test(target);
}

function escapeAttr(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}
