// Bringing a step's target into view at the run's pace, and remembering it so the step's
// screenshot can mark it.
import type { Locator, Page } from "playwright";
import type { TargetBox } from "@witnessai/schema";
import { noteUsedElement } from "./locators.js";
import type { RunPace } from "./pace.js";

/** The last target each page showed, with the URL then, so the step's screenshot can mark it. */
export const shownTargets = new WeakMap<Page, { box: TargetBox; url: string }>();

export async function rememberTarget(locator: Locator) {
  const page = locator.page();
  // The next step's target, if its name matches several elements, is the one nearest this.
  await noteUsedElement(locator);
  const rect = await locator.first().boundingBox({ timeout: 1_000 }).catch(() => null);
  const size = page.viewportSize();
  if (!rect || !size || rect.width <= 0 || rect.height <= 0) {
    shownTargets.delete(page);
    return;
  }
  shownTargets.set(page, {
    box: { ...rect, viewportWidth: size.width, viewportHeight: size.height },
    url: page.url(),
  });
}

/** The target to mark on a step's screenshot: only if the page hasn't moved to another URL since. */
export function takeShownTarget(page: Page): TargetBox | undefined {
  const shown = shownTargets.get(page);
  shownTargets.delete(page);
  return shown && shown.url === page.url() ? shown.box : undefined;
}

export async function showInView(locator: Locator, pace: RunPace) {
  await showInViewOnly(locator, pace);
  await rememberTarget(locator);
}

async function showInViewOnly(locator: Locator, pace: RunPace) {
  if (!pace.smoothScroll) {
    // Playwright scrolls actionable elements itself; only asserts need this, and instantly.
    await locator.scrollIntoViewIfNeeded().catch(() => undefined);
    return;
  }
  await locator.evaluate((element) => {
    element.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
  }).catch(async () => {
    await locator.scrollIntoViewIfNeeded();
  });
  await pause(pace.settleMs);
}

export async function pause(ms: number) {
  if (ms <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Answers browser confirm boxes ("Move to the recycle bin?") OK, as the person clicking would.
 * Playwright cancels them otherwise, so a Delete click would quietly do nothing.
 */
export function answerDialogs(page: Page) {
  page.on("dialog", (dialog) => void dialog.accept().catch(() => undefined));
}
