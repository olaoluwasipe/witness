// The Expect checks a case makes after its steps (text shown, URL, response status, counts).
import { type Page } from "playwright";
import { collapseSpace, looksLikeCssSelector, targetKindDef, type CaseSpec, type TargetKind, type TraceActionType } from "@witnessai/schema";
import { resolveLocator } from "./locators.js";
import type { ConsoleError, NetworkFailure, TargetConfig } from "./run-config.js";
import { showInView } from "./run-view.js";

export async function executeExpect(
  page: Page,
  expect: CaseSpec["expects"][number],
  target: TargetConfig,
  consoleErrors: ConsoleError[],
  responses: NetworkFailure[] = [],
): Promise<{
  type: TraceActionType;
  selector: string | null;
  candidates: string[];
  value: string | null;
}> {
  if (expect.kind === "no_js_errors") {
    if (consoleErrors.length > 0) {
      throw new Error(consoleErrors.map((entry) => entry.text).join("; "));
    }
    return { type: "assert", selector: null, candidates: [], value: "no_js_errors" };
  }
  await assertCheck(page, expect, target, responses);
  return {
    type: "assert",
    selector: checkSelector(expect),
    candidates: [],
    value: checkValue(expect),
  };
}

export async function assertCheck(
  page: Page,
  check: Exclude<CaseSpec["expects"][number], { kind: "no_js_errors" }>,
  target: TargetConfig,
  responses: NetworkFailure[],
  timeoutMs?: number,
) {
  if (check.kind === "visible_text") {
    for (const text of check.texts) {
      const needle = collapseSpace(text);
      // Any visible copy counts: a hidden one earlier in the page (a mobile layout, a template)
      // shouldn't hide it. A dropdown showing the text as its chosen option counts too.
      const locator = page
        .getByText(needle, { exact: false })
        .or(page.locator("select").filter({ has: page.locator("option:checked", { hasText: needle }) }))
        .filter({ visible: true })
        .first();
      await locator.waitFor({ state: "visible", ...(timeoutMs ? { timeout: timeoutMs } : {}) });
      await showInView(locator, target.pace);
    }
    return;
  }
  if (check.kind === "field_or_text") {
    const found = await resolveLocator(page, check.target, target.selectorPreference, "any", "textbox");
    await showInView(found.locator, target.pace);
    const inputValue = await found.locator.inputValue().catch(() => null);
    const text = (await found.locator.innerText().catch(() => "")).trim();
    if (inputValue !== check.value && !text.includes(check.value)) {
      throw new Error(`Expected "${check.target}" to be "${check.value}", got "${inputValue ?? text}"`);
    }
    return;
  }
  if (check.kind === "url") {
    // A click that navigates may still be on its way: give the address a moment to change.
    const deadline = Date.now() + (timeoutMs ?? 5_000);
    let current = page.url();
    while (!urlMatches(current, check.value, check.match ?? "contains") && Date.now() < deadline) {
      await page.waitForTimeout(100);
      current = page.url();
    }
    if (!urlMatches(current, check.value, check.match ?? "contains")) {
      throw new Error(`Expected url to ${check.match ?? "contain"} "${check.value}", got "${current}"`);
    }
    return;
  }
  if (check.kind === "http_status") {
    const method = check.method?.trim().toUpperCase();
    const hits = responses.filter(
      (entry) =>
        urlMatches(entry.url, check.url, "contains") &&
        (!method || entry.method.toUpperCase() === method),
    );
    const last = hits.at(-1);
    if (!last || last.status !== check.status) {
      throw new Error(
        `Expected status ${check.status} for ${check.url}, got ${last?.status ?? "no matching response"}`,
      );
    }
    return;
  }
  const count = await countElements(page, check.target, check.as, target);
  if (count !== check.count) {
    throw new Error(`Expected ${check.count} of "${check.target}", found ${count}`);
  }
}

function urlMatches(current: string, expected: string, match: "contains" | "equals") {
  const needle = expected.trim();
  if (match === "equals") {
    try {
      const url = new URL(current);
      return url.href === needle || url.pathname === needle || url.href.replace(/\/$/, "") === needle.replace(/\/$/, "");
    } catch {
      return current === needle;
    }
  }
  try {
    const url = new URL(current);
    return url.href.includes(needle) || url.pathname.includes(needle);
  } catch {
    return current.includes(needle);
  }
}

/** Counts only elements a person could see: a hidden form's button isn't "on the page". */
async function countElements(
  page: Page,
  target: string,
  kind: TargetKind | undefined,
  config: TargetConfig,
) {
  if (looksLikeCssSelector(target)) {
    return page.locator(target).filter({ visible: true }).count();
  }
  if (kind && kind !== "any") {
    const css = targetKindDef(kind).css;
    if (css) {
      return page.locator(css).filter({ hasText: target, visible: true }).count();
    }
  }
  try {
    const found = await resolveLocator(page, target, config.selectorPreference, "any", kind ?? "any");
    return found.locator.filter({ visible: true }).count();
  } catch {
    return page.getByText(target, { exact: false }).filter({ visible: true }).count();
  }
}

function checkSelector(check: Exclude<CaseSpec["expects"][number], { kind: "no_js_errors" }>) {
  if (check.kind === "visible_text") {
    return check.texts.map((text) => `text=${text}`).join(", ");
  }
  if (check.kind === "field_or_text") {
    return check.target;
  }
  if (check.kind === "url") {
    return check.value;
  }
  if (check.kind === "http_status") {
    return check.url;
  }
  return check.target;
}

function checkValue(check: Exclude<CaseSpec["expects"][number], { kind: "no_js_errors" }>) {
  if (check.kind === "visible_text") {
    return check.texts.join(", ");
  }
  if (check.kind === "field_or_text") {
    return check.value;
  }
  if (check.kind === "url") {
    return check.value;
  }
  if (check.kind === "http_status") {
    return String(check.status);
  }
  return String(check.count);
}
