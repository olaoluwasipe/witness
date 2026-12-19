/**
 * How fast a run moves.
 *
 * `watch` is for people: actions are slowed, the page scrolls smoothly, and each step holds
 * on screen so the video and live browser are easy to follow.
 * `fast` is for CI: no artificial delays. Playwright still waits for every element to be
 * actionable, so only the pauses added for the viewer go away (and the painted cursor).
 */
export type RunPaceName = "watch" | "fast";

export type RunPace = {
  name: RunPaceName;
  /** Playwright `slowMo`, applied to every browser operation. */
  slowMoMs: number;
  /** Hold after each step before its screenshot. */
  stepDwellMs: number;
  /** Hold after scrolling an element into view. */
  settleMs: number;
  smoothScroll: boolean;
  /** Whether the product's Show cursor toggle applies. */
  allowCursor: boolean;
};

const WATCH: Omit<RunPace, "slowMoMs"> = {
  name: "watch",
  stepDwellMs: 1_100,
  settleMs: 350,
  smoothScroll: true,
  allowCursor: true,
};

const FAST: RunPace = {
  name: "fast",
  slowMoMs: 0,
  stepDwellMs: 0,
  settleMs: 0,
  smoothScroll: false,
  allowCursor: false,
};

function configuredPace(): RunPaceName | "auto" {
  const value = process.env.WITNESS_RUN_PACE?.trim().toLowerCase();
  return value === "watch" || value === "fast" ? value : "auto";
}

/**
 * Suite runs (CI and git hooks, `POST /api/targets/:id/suite-runs`) go fast; runs started from
 * the workbench are watched. `WITNESS_RUN_PACE=watch|fast` forces one pace for every run.
 */
export function runPace(input: { suiteRunId: string | null; showCursor: boolean }): RunPace {
  const configured = configuredPace();
  const name = configured === "auto" ? (input.suiteRunId ? "fast" : "watch") : configured;
  if (name === "fast") {
    return FAST;
  }
  return { ...WATCH, slowMoMs: input.showCursor ? 40 : 180 };
}
