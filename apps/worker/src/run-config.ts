// A product's run settings as the worker uses them, and Playwright context options for a viewport.
import { devices, type BrowserContextOptions } from "playwright";
import { cssViewport, resolveRunViewport, type Trace, type ViewportItem } from "@witnessai/schema";
import { DEFAULT_SELECTOR_PREFERENCE } from "./locators.js";
import { runPace, type RunPace } from "./pace.js";

export type TargetConfig = {
  id?: string;
  baseUrl: string;
  viewportCatalog: unknown;
  viewport: { width: number; height: number };
  timezone: string;
  selectorPreference: string[];
  waitStrategy: string;
  loginRecipe: unknown;
  showCursor: boolean;
  pace: RunPace;
};

export function playwrightContextFromItem(item: ViewportItem): BrowserContextOptions {
  const named = item.playwrightDevice ? devices[item.playwrightDevice] : undefined;
  if (named) {
    return {
      ...named,
      viewport: named.viewport ?? { width: item.width, height: item.height },
    };
  }
  return {
    viewport: { width: item.width, height: item.height },
    ...(item.isMobile !== undefined ? { isMobile: item.isMobile } : {}),
    ...(item.hasTouch !== undefined ? { hasTouch: item.hasTouch } : {}),
    ...(item.deviceScaleFactor !== undefined ? { deviceScaleFactor: item.deviceScaleFactor } : {}),
    ...(item.userAgent ? { userAgent: item.userAgent } : {}),
  };
}

/** The run settings for a product outside a run (recording replays): real pace, no cursor. */
export function targetConfigFor(row: {
  id: string;
  baseUrl: string;
  viewport: unknown;
  timezone: string;
  selectorPreference: unknown;
  waitStrategy: string;
  loginRecipe: unknown;
}): TargetConfig {
  return {
    id: row.id,
    baseUrl: row.baseUrl,
    viewportCatalog: row.viewport,
    viewport: cssViewport(resolveRunViewport(row.viewport, null)),
    timezone: row.timezone,
    selectorPreference: readStringArray(row.selectorPreference, DEFAULT_SELECTOR_PREFERENCE),
    waitStrategy: row.waitStrategy,
    loginRecipe: row.loginRecipe,
    showCursor: false,
    pace: runPace({ suiteRunId: null, showCursor: false }),
  };
}

export function readStringArray(value: unknown, fallback: string[]) {
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value;
  }
  if (typeof value === "string") {
    try {
      return readStringArray(JSON.parse(value), fallback);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export type ConsoleError = NonNullable<Trace["console"]>[number];
export type NetworkFailure = NonNullable<Trace["networkFailures"]>[number];
