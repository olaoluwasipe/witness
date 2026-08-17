import type { Page } from "playwright";

export type WaitStrategy = "load" | "networkidle_capped" | "inertia:finish";

export async function waitForTarget(page: Page, strategy: WaitStrategy) {
  if (strategy === "networkidle_capped") {
    await page.waitForLoadState("domcontentloaded");
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
    return;
  }

  if (strategy === "inertia:finish") {
    await page.waitForFunction(
      () =>
        typeof (window as unknown as { Inertia?: unknown }).Inertia !== "undefined",
      { timeout: 2_000 },
    ).catch(() => undefined);
    return;
  }

  await page.waitForLoadState("load");
}
