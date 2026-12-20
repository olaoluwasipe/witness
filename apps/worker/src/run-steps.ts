// One case step in the page: find its target and act on it (click, fill, choose, upload, wait…).
import { join } from "node:path";
import { type Frame, type Locator, type Page } from "playwright";
import { tenantRetryUrl, waitTarget, type CaseSpecActionStep, type TargetKind, type TraceActionType } from "@witnessai/schema";
import { resolveLocator } from "./locators.js";
import { clickLocator, fillLocator, movePointerTo } from "./pointer.js";
import { downloadToFile, isMissingObject, productFileKey } from "./s3.js";
import { resolveTargetUrl } from "./urls.js";
import { executeExpect } from "./run-checks.js";
import type { NetworkFailure, TargetConfig } from "./run-config.js";
import { pause, showInView } from "./run-view.js";

function locateKind(step: CaseSpecActionStep): TargetKind {
  if (step.as) {
    return step.as;
  }
  if (step.intent === "set") {
    return "textbox";
  }
  if (step.intent === "choose") {
    return "select";
  }
  if (step.intent === "submit") {
    return "button";
  }
  return "any";
}

export async function executeStep(
  page: Page,
  step: CaseSpecActionStep,
  target: TargetConfig,
  workDir: string,
  responses: NetworkFailure[] = [],
): Promise<{
  type: TraceActionType;
  selector: string | null;
  candidates: string[];
  value: string | null;
}> {
  switch (step.intent) {
    case "navigate": {
      const url = resolveTargetUrl(target.baseUrl, step.route);
      const waitUntil = target.waitStrategy === "networkidle_capped" ? "domcontentloaded" : "load";
      await page.goto(url, { waitUntil });
      const retry = tenantRetryUrl(url, page.url());
      if (retry) {
        // Sent to a tenant's own host: open the page asked for there.
        await page.goto(retry, { waitUntil });
      }
      if (target.waitStrategy === "networkidle_capped") {
        await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
      }
      return { type: "goto", selector: step.route ?? null, candidates: [], value: retry ?? url };
    }
    case "click": {
      const found = await resolveLocator(
        page,
        required(step.target, "click needs a target"),
        target.selectorPreference,
        "click",
        locateKind(step),
      );
      await showInView(found.locator, target.pace);
      await clickThenSettle(page, found.locator, target);
      return {
        type: "click",
        selector: found.selector,
        candidates: found.candidates,
        value: step.target ?? null,
      };
    }
    case "set": {
      if (step.as === "file") {
        return setFileStep(page, step, target, workDir);
      }
      const found = await resolveLocator(
        page,
        required(step.target, "set needs a target"),
        target.selectorPreference,
        "fill",
        locateKind(step),
      );
      await showInView(found.locator, target.pace);
      await fillLocator(page, found.locator, required(step.value, "set needs a value"), target.showCursor);
      return {
        type: "fill",
        selector: found.selector,
        candidates: found.candidates,
        value: step.value ?? null,
      };
    }
    case "choose": {
      const found = await resolveLocator(
        page,
        required(step.target, "choose needs a target"),
        target.selectorPreference,
        "fill",
        locateKind(step),
      );
      await showInView(found.locator, target.pace);
      await chooseValue(page, found.locator, required(step.value, "choose needs a value"), target.showCursor);
      return {
        type: "select",
        selector: found.selector,
        candidates: found.candidates,
        value: step.value ?? null,
      };
    }
    case "hover": {
      // Rest the pointer on it, for menus that open on hover; the next step clicks inside.
      const found = await resolveLocator(
        page,
        required(step.target, "hover needs a target"),
        target.selectorPreference,
        "click",
        locateKind(step),
      );
      await showInView(found.locator, target.pace);
      if (target.showCursor) {
        await movePointerTo(page, found.locator);
      }
      await found.locator.hover();
      await page.waitForTimeout(150);
      return {
        type: "hover",
        selector: found.selector,
        candidates: found.candidates,
        value: step.target ?? null,
      };
    }
    case "submit": {
      if (step.target) {
        const found = await resolveLocator(
          page,
          step.target,
          target.selectorPreference,
          "click",
          locateKind(step),
        );
        await showInView(found.locator, target.pace);
        await clickLocator(page, found.locator, target.showCursor);
        return {
          type: "click",
          selector: found.selector,
          candidates: found.candidates,
          value: step.target,
        };
      }
      const submit = page.locator('button[type="submit"], input[type="submit"]').first();
      if (await submit.isVisible().catch(() => false)) {
        await showInView(submit, target.pace);
        await clickLocator(page, submit, target.showCursor);
        return {
          type: "click",
          selector: 'button[type="submit"]',
          candidates: ['button[type="submit"]'],
          value: null,
        };
      }
      await page.keyboard.press("Enter");
      return { type: "press", selector: null, candidates: [], value: "Enter" };
    }
    case "wait": {
      // Older cases kept "for" from "wait for Saved".
      const waitFor = step.target ? waitTarget(step.target) : step.target;
      const ms = parseTimeout(step.value ?? waitFor);
      if (ms !== null) {
        await pause(ms);
        return { type: "wait", selector: null, candidates: [], value: String(ms) };
      }
      const found = await resolveLocator(
        page,
        required(waitFor, "wait needs a target or timeout"),
        target.selectorPreference,
        "any",
        locateKind(step),
      );
      await found.locator.waitFor({ state: "visible" });
      return {
        type: "wait",
        selector: found.selector,
        candidates: found.candidates,
        value: waitFor ?? null,
      };
    }
    case "assert": {
      if (step.target && step.value) {
        const found = await resolveLocator(
          page,
          step.target,
          target.selectorPreference,
          "any",
          locateKind(step),
        );
        await showInView(found.locator, target.pace);
        const inputValue = await found.locator.inputValue().catch(() => null);
        const text = (await found.locator.innerText().catch(() => "")).trim();
        if (inputValue !== step.value && !text.includes(step.value)) {
          throw new Error(
            `Expected "${step.target}" to be "${step.value}", got "${inputValue ?? text}"`,
          );
        }
        return {
          type: "assert",
          selector: found.selector,
          candidates: found.candidates,
          value: step.value,
        };
      }
      if (step.as && step.target) {
        const found = await resolveLocator(
          page,
          step.target,
          target.selectorPreference,
          "any",
          locateKind(step),
        );
        await found.locator.waitFor({ state: "visible" });
        await showInView(found.locator, target.pace);
        return {
          type: "assert",
          selector: found.selector,
          candidates: found.candidates,
          value: step.target,
        };
      }
      return executeExpect(
        page,
        step.target
          ? { kind: "visible_text", texts: [step.target] }
          : { kind: "visible_text", texts: [required(step.value, "assert needs a target or value")] },
        target,
        [],
        responses,
      );
    }
    default:
      throw new Error(`Unsupported intent: ${String(step.intent)}`);
  }
}

async function chooseValue(page: Page, locator: Locator, value: string, showCursor: boolean) {
  const tag = await locator.evaluate((element) => element.tagName.toLowerCase());
  if (tag === "select") {
    if (showCursor) {
      await movePointerTo(page, locator);
    }
    try {
      await locator.selectOption({ label: value });
    } catch {
      await locator.selectOption({ value });
    }
    return;
  }
  await clickLocator(page, locator, showCursor);
  const option = page.getByRole("option", { name: value });
  if ((await option.count()) > 0) {
    await clickLocator(page, option.first(), showCursor);
    return;
  }
  // A dropdown you type into (react-select, comboboxes that search as you type) may list the
  // option only once its text is typed.
  const filterInput = await typeToFilterInput(locator);
  if (filterInput) {
    await filterInput.fill(value);
    const filtered = page.getByRole("option", { name: value });
    if (await filtered.first().waitFor({ state: "visible", timeout: 5_000 }).then(() => true, () => false)) {
      await clickLocator(page, filtered.first(), showCursor);
      return;
    }
  }
  await clickLocator(page, page.getByText(value, { exact: false }).first(), showCursor);
}

/** The editable text input of a dropdown (itself or inside it), for typing to filter its options. */
async function typeToFilterInput(locator: Locator): Promise<Locator | null> {
  const where = await locator
    .evaluate((element) => {
      const input = element.matches("input") ? element : element.querySelector("input");
      if (!(input instanceof HTMLInputElement) || input.readOnly || input.disabled) return null;
      if (!["text", "search", ""].includes(input.type)) return null;
      return input === element ? "self" : "inside";
    })
    .catch(() => null);
  return where === "self" ? locator : where === "inside" ? locator.locator("input").first() : null;
}

/**
 * Click, and if the click starts a navigation (a new page, or an in-app route change) within a
 * moment, wait for it to load, so the next step looks at the page the click led to.
 */
async function clickThenSettle(page: Page, locator: Locator, target: TargetConfig) {
  let navigated = false;
  const onNavigate = (frame: Frame) => {
    if (frame === page.mainFrame()) {
      navigated = true;
    }
  };
  page.on("framenavigated", onNavigate);
  try {
    await clickLocator(page, locator, target.showCursor);
    const until = Date.now() + 400;
    while (!navigated && Date.now() < until) {
      await page.waitForTimeout(50);
    }
  } finally {
    page.off("framenavigated", onNavigate);
  }
  if (!navigated) {
    return;
  }
  await page.waitForLoadState("domcontentloaded").catch(() => undefined);
  if (target.waitStrategy === "networkidle_capped") {
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
  }
}

function required(value: string | undefined, message: string) {
  if (!value?.trim()) {
    throw new Error(message);
  }
  return value;
}

/**
 * Upload a test file: into the file input with that label, or, when the input is hidden behind
 * a button ("Upload invoice"), through the file picker that clicking the button opens.
 */
async function setFileStep(page: Page, step: CaseSpecActionStep, target: TargetConfig, workDir: string) {
  const name = required(step.target, "set needs a target");
  const dest = await downloadProductFile(target.id, required(step.value, "set needs a file name"), workDir);
  let input: Awaited<ReturnType<typeof resolveLocator>>;
  try {
    input = await resolveLocator(page, name, target.selectorPreference, "fill", "file");
  } catch (error) {
    const opener = await resolveLocator(page, name, target.selectorPreference, "click", "any").catch(() => null);
    if (!opener) {
      throw error;
    }
    await showInView(opener.locator, target.pace);
    const chooser = page.waitForEvent("filechooser", { timeout: 5_000 });
    await clickLocator(page, opener.locator, target.showCursor);
    await (await chooser.catch(() => {
      throw new Error(`Clicking "${name}" didn't open a file picker`);
    })).setFiles(dest);
    return { type: "fill" as const, selector: opener.selector, candidates: opener.candidates, value: step.value ?? null };
  }
  await input.locator.setInputFiles(dest);
  return { type: "fill" as const, selector: input.selector, candidates: input.candidates, value: step.value ?? null };
}

async function downloadProductFile(targetId: string | undefined, name: string, destDir: string) {
  if (!targetId) {
    throw new Error("Product is missing an id");
  }
  const { key, name: safe } = productFileKey(targetId, name);
  const dest = join(destDir, safe);
  try {
    await downloadToFile(key, dest);
  } catch (error) {
    if (isMissingObject(error)) {
      throw new Error(`No test file "${name}" on this product`);
    }
    throw error;
  }
  return dest;
}

function parseTimeout(value: string | undefined) {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}
