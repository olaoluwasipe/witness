import type { ElementHandle, Frame, Locator, Page } from "playwright";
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

/** `exact`: the same match on the whole name, tried before any partial match. */
type Attempt = { name: string; locator: Locator; exact?: Locator };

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

  const found = await pickVisible(page, attempts);
  if (found) {
    return finish({ locator: found.locator, selector: found.name, candidates }, kind);
  }

  // Not on the page itself: look inside its iframes (embedded forms, editors, payment fields).
  const pickInFrames = async () => {
    for (const frame of page.frames()) {
      if (frame === page.mainFrame() || frame.isDetached()) continue;
      const inFrame = await pickVisible(page, buildAttempts(frame, label, preference, mode, kind));
      if (inFrame) {
        return finish({ locator: inFrame.locator, selector: `${inFrame.name} in a frame`, candidates }, kind);
      }
    }
    return null;
  };
  const framed = await pickInFrames();
  if (framed) {
    return framed;
  }

  const [first, ...rest] = attempts;
  if (!first) {
    throw new Error(`Could not find "${label}"`);
  }

  const combined = rest.reduce(
    (current, attempt) => current.or(attempt.locator),
    first.locator,
  );

  const timeoutMs = options.timeoutMs ?? 8_000;
  const deadline = Date.now() + timeoutMs;
  if (page.frames().length > 1) {
    // Wait for it on the page or in a frame, whichever shows it first.
    while (Date.now() < deadline) {
      if (await combined.first().isVisible().catch(() => false)) break;
      const appearedInFrame = await pickInFrames();
      if (appearedInFrame) return appearedInFrame;
      await page.waitForTimeout(250);
    }
  }

  try {
    await combined.first().waitFor({ state: "visible", timeout: Math.max(1, deadline - Date.now()) });
  } catch {
    const suggestions = rankLocatorSuggestions(label, await visibleTargetCandidates(page), {
      wanted: mode === "fill" || ["textbox", "select"].includes(kind) ? "fill" : mode === "click" ? "click" : "any",
    });
    const hint = suggestions.length > 0 ? ` Did you mean ${suggestions.map((item) => `"${item.target}"`).join(", ")}?` : "";
    throw new LocatorNotFoundError(`Could not find "${label}". Tried ${candidates.join(", ")}.${hint}`, suggestions);
  }

  const appeared = await pickVisible(page, attempts);
  if (appeared) {
    return finish({ locator: appeared.locator, selector: appeared.name, candidates }, kind);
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

/** The element each page's last step used, to choose between equally good matches. */
const lastUsed = new WeakMap<Page, ElementHandle>();

/** Remember the element a step just used. */
export async function noteUsedElement(locator: Locator) {
  const handle = await locator.first().elementHandle({ timeout: 1_000 }).catch(() => null);
  if (handle) {
    lastUsed.set(locator.page(), handle);
  } else {
    lastUsed.delete(locator.page());
  }
}

// How close each element is to `last`: the depth of their deepest shared ancestor. On a page
// where nothing has been used yet (`last` is gone), elements in the main content score 1 and the
// rest (headers, sidebars, overlays such as dev-tool widgets) 0. Built from a string, so the
// bundler's helpers don't leak into the page.
const CLOSENESS = new Function(
  "els",
  "last",
  `const depth = (n) => { let d = 0; while (n && n.parentNode) { d++; n = n.parentNode; } return d; };
   if (!last || !last.isConnected) return els.map((el) => (el.closest("main, [role=main]") ? 1 : 0));
   const up = new Set();
   for (let n = last; n; n = n.parentNode) up.add(n);
   return els.map((el) => { let n = el; while (n && !up.has(n)) n = n.parentNode; return n ? depth(n) : 0; });`,
) as (els: Element[], last: Node) => number[];

/**
 * The visible element to use: whole-name matches before partial ones and, among several, the one
 * nearest the element the last step used ("Search" right after filling a search field is that
 * form's button, not the one in the top bar). Otherwise the first, in attempt order.
 */
async function pickVisible(page: Page, attempts: Attempt[]): Promise<{ locator: Locator; name: string } | null> {
  for (const exactPass of [true, false]) {
    const matches: { locator: Locator; name: string; count: number }[] = [];
    for (const attempt of attempts) {
      const base = exactPass ? (attempt.exact ?? attempt.locator) : attempt.locator;
      const visible = base.filter({ visible: true });
      const count = await visible.count().catch(() => 0);
      if (count > 0) {
        matches.push({ locator: visible, name: attempt.name, count });
      }
    }
    const [firstMatch] = matches;
    if (!firstMatch) {
      continue;
    }
    let last = lastUsed.get(page) ?? null;
    // After a navigation the remembered element belongs to the old page and can't be passed in.
    if (last && !(await last.evaluate((el) => el.isConnected).catch(() => false))) {
      lastUsed.delete(page);
      last = null;
    }
    const total = matches.reduce((sum, match) => sum + match.count, 0);
    if (total === 1) {
      return { locator: firstMatch.locator.first(), name: firstMatch.name };
    }
    let best = { score: -1, locator: firstMatch.locator.first(), name: firstMatch.name };
    for (const match of matches) {
      // `last` may be null (nothing used on this page yet); the page code handles that.
      const evaluateAll = match.locator.evaluateAll.bind(match.locator) as unknown as (
        fn: typeof CLOSENESS,
        arg: ElementHandle | null,
      ) => Promise<number[]>;
      const scores = await evaluateAll(CLOSENESS, last).catch(() => [] as number[]);
      scores.forEach((score, index) => {
        if (score > best.score) {
          best = { score, locator: match.locator.nth(index), name: match.name };
        }
      });
    }
    return { locator: best.locator, name: best.name };
  }
  return null;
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
  page: Page | Frame,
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
      ...loose((exact) => page.getByText(target, { exact })),
    });
    return attempts;
  }

  if (resolved === "placeholder") {
    attempts.push({
      name: `getByPlaceholder(${target})`,
      ...loose((exact) => page.getByPlaceholder(target, { exact })),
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
            ...loose((exact) => page.getByText(target, { exact })),
          });
        }
        break;
      default:
        break;
    }
  }

  return attempts;
}

function ariaAttempts(page: Page | Frame, target: string, kind: TargetKind, mode: LocateMode): Attempt[] {
  const def = targetKindDef(kind);
  if (kind === "any" || def.relative) {
    return mixedAriaAttempts(page, target, mode);
  }

  const attempts: Attempt[] = [];
  if (def.labeled) {
    attempts.push(labelAttempt(page, target, mode));
  }
  if (def.placeholder) {
    attempts.push({
      name: `getByPlaceholder(${target})`,
      ...loose((exact) => page.getByPlaceholder(target, { exact })),
    });
  }
  if (def.alt) {
    attempts.push({
      name: `getByAltText(${target})`,
      ...loose((exact) => page.getByAltText(target, { exact })),
    });
  }
  for (const role of def.roles ?? []) {
    const level = def.headingLevel;
    attempts.push({
      name: level ? `getByRole(${role}[level=${level}], ${target})` : `getByRole(${role}, ${target})`,
      ...loose((exact) =>
        page.getByRole(role as Parameters<Page["getByRole"]>[0], {
          name: target,
          exact,
          ...(level ? { level } : {}),
        }),
      ),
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

/** Elements you can type into or pick from. */
const FILLABLE =
  'input:not([type="hidden"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"], [role="spinbutton"]';

/**
 * A label match. A label also matches aria-label, so "Contact" can find a sidebar link labelled
 * "Contacts"; when filling, only fields count.
 */
function labelAttempt(page: Page | Frame, target: string, mode: LocateMode): Attempt {
  return {
    name: `getByLabel(${target})`,
    ...loose((exact) => {
      const locator = page.getByLabel(target, { exact });
      return mode === "fill" ? locator.and(page.locator(FILLABLE)) : locator;
    }),
  };
}

/** A name match, with the same match on the whole name to try first. */
function loose(make: (exact: boolean) => Locator): { locator: Locator; exact: Locator } {
  return { locator: make(false), exact: make(true) };
}

function mixedAriaAttempts(page: Page | Frame, target: string, mode: LocateMode): Attempt[] {
  const attempts: Attempt[] = [
    labelAttempt(page, target, mode),
    ...idAttempts(page, target),
  ];
  if (mode === "fill" || mode === "any") {
    attempts.push(
      {
        name: `getByPlaceholder(${target})`,
        ...loose((exact) => page.getByPlaceholder(target, { exact })),
      },
      {
        name: `getByRole(textbox, ${target})`,
        ...loose((exact) => page.getByRole("textbox", { name: target, exact })),
      },
      {
        name: `getByRole(combobox, ${target})`,
        ...loose((exact) => page.getByRole("combobox", { name: target, exact })),
      },
    );
  }
  if (mode === "click" || mode === "any") {
    attempts.push(
      {
        name: `getByRole(button, ${target})`,
        ...loose((exact) => page.getByRole("button", { name: target, exact })),
      },
      {
        name: `getByRole(link, ${target})`,
        ...loose((exact) => page.getByRole("link", { name: target, exact })),
      },
      {
        name: `getByRole(menuitem, ${target})`,
        ...loose((exact) => page.getByRole("menuitem", { name: target, exact })),
      },
    );
  }
  return attempts;
}

function idAttempts(page: Page | Frame, target: string): Attempt[] {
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

function narrow(page: Page | Frame, locator: Locator, kind: TargetKind): Locator {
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
