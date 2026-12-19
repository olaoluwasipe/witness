import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devices, type BrowserContext, type BrowserContextOptions, type Frame, type Locator, type Page } from "playwright";
import { prisma } from "@witnessai/db";
import type { Prisma } from "@witnessai/db";
import {
  caseSpecSchema,
  resolveLoginPersona,
  tenantRetryUrl,
  waitTarget,
  shouldUseSavedLogin,
  isAnonymousPersona,
  activeGuard,
  collapseSpace,
  cssViewport,
  guardLabel,
  isBranchStep,
  resolveRunViewport,
  traceSchema,
  targetKindDef,
  type CaseSpec,
  type CaseSpecActionStep,
  type CaseSpecStep,
  type StepGuard,
  type TargetKind,
  type Trace,
  type LocatorSuggestion,
  type TargetBox,
  type TraceAction,
  type TraceActionType,
  type ViewportItem,
} from "@witnessai/schema";
import { openLoginCatalog, openSpecSecrets } from "@witnessai/schema/at-rest";
import {
  applyLoginRecipe,
  loadStorageState,
  persistStorageState,
  staleSessionSignInBase,
} from "./auth/recipes.js";
import { createCancelWatch, RunCancelledError } from "./cancel.js";
import { tryAcquirePersonaLock, type PersonaLock } from "./persona-lock.js";
import { DEFAULT_SELECTOR_PREFERENCE, LocatorNotFoundError, noteUsedElement, resolveLocator } from "./locators.js";
import { clickLocator, fillLocator, installPointer, movePointerTo } from "./pointer.js";
import { startScreencast } from "./screencast.js";
import { downloadToFile, isMissingObject, productFileKey, uploadFile, uploadJson } from "./s3.js";
import { resolveTargetUrl } from "./urls.js";
import { scheduleSuiteRetry, syncSuiteRunStatus } from "./suite-run.js";
import { ORPHANED_RUN_NOTE } from "./reaper.js";
import { runPace, type RunPace } from "./pace.js";
import { leaseBrowser, type BrowserLease } from "./browser-pool.js";

const GUARD_TIMEOUT_MS = 800;
const SECRET_MASK = "••••";

function publicStepValue(step: { secret?: boolean }, value: string | null | undefined) {
  if (step.secret) {
    return SECRET_MASK;
  }
  return value ?? null;
}

const HELLO_SPEC: CaseSpec = caseSpecSchema.parse({
  version: "1",
  title: "hello",
  steps: [
    { id: "s1", intent: "navigate", route: "/fixtures/hello.html" },
    { id: "s2", intent: "click", target: "Say hello" },
  ],
  expects: [
    { kind: "visible_text", texts: ["Hello from WitnessAI"] },
    { kind: "no_js_errors" },
  ],
});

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

type ConsoleError = NonNullable<Trace["console"]>[number];
type NetworkFailure = NonNullable<Trace["networkFailures"]>[number];

/** `deferred`: the run's saved login is busy; the caller should put the job back on the queue. */
export type RunOutcome = "done" | "deferred";

export async function runSpec(runId: string): Promise<RunOutcome> {
  const startedAt = new Date();
  const record = await prisma.run.findUnique({
    where: { id: runId },
    include: {
      case: { include: { target: true } },
      target: true,
    },
  });
  if (!record) {
    throw new Error(`Run ${runId} not found`);
  }

  const cancel = createCancelWatch(runId);
  if (record.status === "cancelled" || (await cancel.check())) {
    await prisma.run.update({
      where: { id: runId },
      data: { status: "cancelled", finishedAt: new Date(), problemNote: "Stopped" },
    });
    await syncSuiteRunStatus(record.suiteRunId);
    await cancel.close();
    return "done";
  }

  const { spec, sealedSpec, target } = loadSpecAndTarget(record);
  target.pace = runPace({ suiteRunId: record.suiteRunId, showCursor: target.showCursor });
  target.showCursor = target.showCursor && target.pace.allowCursor;

  // Take the saved login's lock before claiming, so a run waiting on it stays `queued` and
  // frees this worker slot for runs that can go now.
  let personaLock: PersonaLock | null = null;
  const lockName = record.status === "queued" ? personaLockName(target, spec) : null;
  if (lockName && target.id) {
    personaLock = await tryAcquirePersonaLock(target.id, lockName);
    if (!personaLock) {
      await cancel.dispose();
      return "deferred";
    }
  }

  const claimed = await prisma.run.updateMany({
    where: { id: runId, status: "queued" },
    data: { status: "running", startedAt, specSnapshot: sealedSpec },
  });
  if (claimed.count === 0 || (await cancel.check())) {
    if (await cancel.check()) {
      await prisma.run.update({
        where: { id: runId },
        data: { status: "cancelled", finishedAt: new Date(), problemNote: "Stopped" },
      });
    } else {
      // BullMQ only hands a job out again after the worker that held it stopped renewing its
      // lock (crashed or was killed). Don't replay steps against the target; close it out.
      await prisma.run.updateMany({
        where: { id: runId, status: "running" },
        data: { status: "error", finishedAt: new Date(), problemNote: ORPHANED_RUN_NOTE },
      });
      await scheduleSuiteRetry(runId).catch(() => undefined);
    }
    await personaLock?.release().catch(() => undefined);
    await syncSuiteRunStatus(record.suiteRunId);
    await cancel.close();
    return "done";
  }

  const workDir = await mkdtemp(join(tmpdir(), "witness-spec-"));
  const videoDir = join(workDir, "video");
  await mkdir(videoDir, { recursive: true });

  const consoleErrors: ConsoleError[] = [];
  const networkFailures: NetworkFailure[] = [];
  const capturedResponses: NetworkFailure[] = [];
  const actions: TraceAction[] = [];

  let browserLease: BrowserLease | undefined;
  let context: BrowserContext | undefined;
  let page: Page | undefined;
  // Playwright's video starts when the page opens.
  let videoStartedAt: number | null = null;
  let closed = false;
  let stopScreencast: () => Promise<void> = async () => undefined;
  let cancelTimer: ReturnType<typeof setInterval> | undefined;

  const closeBrowser = async () => {
    if (closed) {
      return;
    }
    closed = true;
    if (cancelTimer) {
      clearInterval(cancelTimer);
    }
    await stopScreencast().catch(() => undefined);
    await page?.close().catch(() => undefined);
    // Closing the context finishes the video file; the Chromium process stays for the next run.
    await context?.close().catch(() => undefined);
    await browserLease?.release().catch(() => undefined);
  };

  try {
    const catalog = openLoginCatalog(target.loginRecipe);
    if (
      shouldUseSavedLogin(spec.setup) &&
      !isAnonymousPersona(spec.setup?.persona) &&
      !resolveLoginPersona(catalog, spec.setup)
    ) {
      throw new Error(`No login named "${spec.setup?.persona?.trim()}" on this product`);
    }
    const resolved = resolveLoginPersona(catalog, spec.setup);
    const recipe = resolved?.recipe ?? null;
    const personaName = resolved?.name ?? "default";
    const shouldLogin = Boolean(recipe && target.id && shouldUseSavedLogin(spec.setup));
    const storedState = shouldLogin ? await loadStorageState(recipe) : undefined;
    let signedInWithCredentials = false;
    const viewportItem = resolveRunViewport(target.viewportCatalog, spec.setup?.viewport);
    target.viewport = cssViewport(viewportItem);

    browserLease = await leaseBrowser(target.pace.slowMoMs);
    context = await browserLease.browser.newContext({
      ...playwrightContextFromItem(viewportItem),
      timezoneId: target.timezone,
      recordVideo: { dir: videoDir, size: target.viewport },
      ...(storedState ? { storageState: storedState } : {}),
    });
    videoStartedAt = Date.now();
    page = await context.newPage();
    page.setDefaultTimeout(12_000);
    if (target.showCursor) {
      await installPointer(page);
    }
    stopScreencast = await startScreencast(page, runId);
    cancelTimer = setInterval(() => {
      void cancel.check().then((stopped) => {
        if (stopped) {
          void page?.close().catch(() => undefined);
        }
      });
    }, 400);

    if (shouldLogin && recipe && target.id && !storedState) {
      await applyLoginRecipe(page, context, recipe, {
        id: target.id,
        baseUrl: target.baseUrl,
        selectorPreference: target.selectorPreference,
        showCursor: target.showCursor,
      }, personaName);
      signedInWithCredentials = true;
    }

    if (!page || !context) {
      throw new Error("Browser was not created");
    }
    const sessionPage = page;
    const sessionContext = context;

    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push({
          level: "error",
          text: message.text(),
          timestamp: new Date().toISOString(),
          url: page?.url(),
        });
      }
    });
    page.on("pageerror", (error) => {
      consoleErrors.push({
        level: "error",
        text: error.message,
        timestamp: new Date().toISOString(),
        url: page?.url(),
      });
    });
    page.on("response", (response) => {
      const entry = {
        url: response.url(),
        status: response.status(),
        method: response.request().method(),
        timestamp: new Date().toISOString(),
      };
      if (capturedResponses.length < 1_000) {
        capturedResponses.push(entry);
      }
      if (response.status() >= 400) {
        networkFailures.push(entry);
      }
    });

    const skipSteps = (steps: CaseSpecStep[]) => {
      for (const step of steps) {
        if (isBranchStep(step)) {
          actions.push(
            makeAction({
              index: actions.length,
              type: "if",
              caseStepId: step.id,
              started: Date.now(),
              url: sessionPage.url(),
              selector: guardLabel(step.check),
              candidates: [],
              value: null,
              screenshot: null,
              ok: true,
              skipped: true,
              error: "skipped",
            }),
          );
          skipSteps(step.then);
          skipSteps(step.else);
          continue;
        }
        actions.push(
          makeAction({
            index: actions.length,
            type: actionTypeFor(step.intent),
            caseStepId: step.id,
            started: Date.now(),
            url: sessionPage.url(),
            selector: step.target ?? step.route ?? null,
            candidates: [],
            value: publicStepValue(step, step.value),
            screenshot: null,
            ok: true,
            skipped: true,
            error: "skipped",
          }),
        );
      }
    };

    const runSteps = async (steps: CaseSpecStep[]): Promise<boolean> => {
      for (const step of steps) {
        if (await cancel.check()) {
          throw new RunCancelledError();
        }
        if (isBranchStep(step)) {
          const index = actions.length;
          const started = Date.now();
          const check = activeGuard(step.check);
          const matched = check ? await guardMatches(sessionPage, check, target, capturedResponses) : false;
          const screenshot = await captureScreenshot(sessionPage, workDir, runId, index).catch(
            () => null,
          );
          actions.push(
            makeAction({
              index,
              type: "if",
              caseStepId: step.id,
              started,
              url: sessionPage.url(),
              selector: guardLabel(step.check),
              candidates: [],
              value: matched ? "yes" : "no",
              screenshot,
              ok: true,
              skipped: false,
              error: matched ? "yes" : "no",
            }),
          );
          const chosen = matched ? step.then : step.else;
          const unused = matched ? step.else : step.then;
          const ok = await runSteps(chosen);
          skipSteps(unused);
          if (!ok) {
            return false;
          }
          continue;
        }

        const index = actions.length;
        const started = Date.now();
        try {
          if (!(await shouldRunStep(sessionPage, step, target, capturedResponses))) {
            const screenshot = await captureScreenshot(sessionPage, workDir, runId, index).catch(
              () => null,
            );
            actions.push(
              makeAction({
                index,
                type: actionTypeFor(step.intent),
                caseStepId: step.id,
                started,
                url: sessionPage.url(),
                selector: step.target ?? step.route ?? null,
                candidates: [],
                value: publicStepValue(step, step.value),
                screenshot,
                ok: true,
                skipped: true,
                error: "skipped",
              }),
            );
            continue;
          }
          shownTargets.delete(sessionPage);
          let result = await executeStep(sessionPage, step, target, workDir, capturedResponses);
          const signInBase =
            step.intent === "navigate" && shouldLogin && recipe && target.id && !signedInWithCredentials
              ? await staleSessionSignInBase(sessionPage, recipe, target.baseUrl)
              : null;
          if (signInBase && recipe && target.id) {
            await applyLoginRecipe(sessionPage, sessionContext, recipe, {
              id: target.id,
              // A tenant's own sign-in page (acme.example.test/login) signs in there.
              baseUrl: signInBase,
              selectorPreference: target.selectorPreference,
              showCursor: target.showCursor,
            }, personaName);
            signedInWithCredentials = true;
            result = await executeStep(sessionPage, step, target, workDir, capturedResponses);
          } else if (signedInWithCredentials && recipe && target.id && step.intent === "navigate") {
            await persistStorageState(sessionContext, recipe, target.id, personaName).catch(() => undefined);
          }
          await pause(target.pace.stepDwellMs);
          const box = takeShownTarget(sessionPage);
          const screenshot = await captureScreenshot(sessionPage, workDir, runId, index);
          actions.push(
            makeAction({
              index,
              type: result.type,
              caseStepId: step.id,
              started,
              url: sessionPage.url(),
              selector: result.selector,
              candidates: result.candidates,
              value: publicStepValue(step, result.value),
              screenshot,
              box,
              ok: true,
              error: null,
            }),
          );
        } catch (error) {
          const screenshot = await captureScreenshot(sessionPage, workDir, runId, index).catch(
            () => null,
          );
          const message = error instanceof Error ? error.message : "Step failed";
          actions.push(
            makeAction({
              index,
              type: actionTypeFor(step.intent),
              caseStepId: step.id,
              started,
              url: sessionPage.url(),
              selector: step.target ?? step.route ?? null,
              candidates: [],
              value: publicStepValue(step, step.value),
              screenshot,
              ok: false,
              error: message,
              suggestions: error instanceof LocatorNotFoundError ? error.suggestions : undefined,
            }),
          );
          return false;
        }
      }
      return true;
    };

    await recordAssumedFixtures(actions, spec, sessionPage);
    await runSteps(spec.steps);

    if (actions.every((action) => action.ok)) {
      for (const expect of spec.expects) {
        const index = actions.length;
        const started = Date.now();
        try {
          const result = await executeExpect(page, expect, target, consoleErrors, capturedResponses);
          await pause(target.pace.stepDwellMs);
          const screenshot = await captureScreenshot(page, workDir, runId, index);
          actions.push(
            makeAction({
              index,
              type: "assert",
              caseStepId: `expect-${index}`,
              started,
              url: page.url(),
              selector: result.selector,
              candidates: result.candidates,
              value: result.value,
              screenshot,
              ok: true,
              error: null,
            }),
          );
        } catch (error) {
          const screenshot = await captureScreenshot(page, workDir, runId, index).catch(
            () => null,
          );
          const message = error instanceof Error ? error.message : "Expectation failed";
          actions.push(
            makeAction({
              index,
              type: "assert",
              caseStepId: `expect-${index}`,
              started,
              url: page.url(),
              selector: null,
              candidates: [],
              value: expect.kind === "visible_text" ? expect.texts.join(", ") : expect.kind,
              screenshot,
              ok: false,
              error: message,
            }),
          );
          break;
        }
      }
    }

    await closeBrowser();

    const videoFiles = await readdir(videoDir);
    const videoName = videoFiles.find((name) => name.endsWith(".webm"));
    const videoKey = videoName ? `runs/${runId}/session.webm` : null;
    if (videoName && videoKey) {
      await uploadFile(videoKey, join(videoDir, videoName), "video/webm");
    }

    const finishedAt = new Date();
    const stopped = await cancel.check();
    const failed = actions.find((action) => !action.ok);
    const assumed = assumedFixtures(spec.setup?.fixtures ?? []);
    const trace = traceSchema.parse({
      version: "1",
      runId,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      ...(videoKey && videoStartedAt ? { videoStartedAt: new Date(videoStartedAt).toISOString() } : {}),
      viewport: target.viewport,
      baseUrl: target.baseUrl,
      actions,
      console: consoleErrors,
      networkFailures,
      ...(assumed.note ? { setup: { assumed: assumed.parts, note: assumed.note } } : {}),
    });
    const traceKey = `runs/${runId}/trace.json`;
    await uploadJson(traceKey, trace);

    await persistOutcome({
      runId,
      actions,
      traceKey,
      videoKey,
      videoStartedAt,
      status: stopped ? "cancelled" : failed ? "failed" : "passed",
      finishedAt,
      failingStepIndex: failed?.index ?? null,
      problemNote: stopped
        ? "Stopped"
        : failed
          ? `Failed at step ${failed.index + 1} (${failed.type}): ${failed.error}`
          : null,
      consoleErrors,
      networkFailures,
    });
  } catch (error) {
    await closeBrowser();
    if (error instanceof RunCancelledError || (await cancel.check())) {
      await prisma.run.update({
        where: { id: runId },
        data: {
          status: "cancelled",
          finishedAt: new Date(),
          problemNote: "Stopped",
          consoleErrors,
          networkFailures,
        },
      });
      return "done";
    }
    const message = error instanceof Error ? error.message : "Spec run failed";
    await prisma.run.update({
      where: { id: runId },
      data: {
        status: "error",
        finishedAt: new Date(),
        problemNote: message,
        consoleErrors,
        networkFailures,
      },
    });
    throw error;
  } finally {
    await personaLock?.release().catch(() => undefined);
    // Queue the retry first, so the suite stays open instead of flashing "failed".
    await scheduleSuiteRetry(runId).catch((error: unknown) => console.error(`retry of ${runId} not queued`, error));
    await syncSuiteRunStatus(record.suiteRunId).catch(() => undefined);
    await cancel.close().catch(() => undefined);
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
  return "done";
}

/** The saved login this run signs in as, if it needs one to itself; null otherwise. */
function personaLockName(target: TargetConfig, spec: CaseSpec): string | null {
  if (!target.id || !shouldUseSavedLogin(spec.setup) || isAnonymousPersona(spec.setup?.persona)) {
    return null;
  }
  try {
    const resolved = resolveLoginPersona(openLoginCatalog(target.loginRecipe), spec.setup);
    // An unknown login fails inside the run with a clear message; nothing to lock.
    return resolved ? (resolved.name ?? "default") : null;
  } catch {
    return null;
  }
}

function loadSpecAndTarget(record: {
  specSnapshot: unknown;
  baseUrlOverride?: string | null;
  case: {
    spec: unknown;
    target: {
      id: string;
      baseUrl: string;
      viewport: unknown;
      timezone: string;
      selectorPreference: unknown;
      waitStrategy: string;
      loginRecipe: unknown;
      showCursor: boolean;
    } | null;
  } | null;
  target: {
    id: string;
    baseUrl: string;
    viewport: unknown;
    timezone: string;
    selectorPreference: unknown;
    waitStrategy: string;
    loginRecipe: unknown;
    showCursor: boolean;
  } | null;
}): { spec: CaseSpec; sealedSpec: CaseSpec; target: TargetConfig } {
  const rawSpec = record.case?.spec ?? record.specSnapshot;
  const sealedSpec = rawSpec ? caseSpecSchema.parse(rawSpec) : HELLO_SPEC;
  const spec = openSpecSecrets(sealedSpec);
  const row = record.case?.target ?? record.target;
  const baseUrl =
    record.baseUrlOverride?.trim() ||
    row?.baseUrl ||
    process.env.WEB_URL ||
    "http://localhost:3201";

  return {
    spec,
    sealedSpec,
    target: {
      id: row?.id,
      baseUrl,
      viewportCatalog: row?.viewport,
      viewport: cssViewport(resolveRunViewport(row?.viewport, null)),
      timezone: row?.timezone ?? process.env.TARGET_TZ ?? "Africa/Lagos",
      selectorPreference: readStringArray(
        row?.selectorPreference,
        DEFAULT_SELECTOR_PREFERENCE,
      ),
      waitStrategy: row?.waitStrategy ?? "load",
      loginRecipe: row?.loginRecipe ?? {},
      showCursor: row?.showCursor ?? false,
      pace: runPace({ suiteRunId: null, showCursor: row?.showCursor ?? false }),
    },
  };
}

async function shouldRunStep(
  page: Page,
  step: CaseSpecActionStep,
  target: TargetConfig,
  responses: NetworkFailure[],
): Promise<boolean> {
  const ifGuard = activeGuard(step.if);
  if (ifGuard && !(await guardMatches(page, ifGuard, target, responses))) {
    return false;
  }
  const unlessGuard = activeGuard(step.unless);
  if (unlessGuard && (await guardMatches(page, unlessGuard, target, responses))) {
    return false;
  }
  return true;
}

async function guardMatches(
  page: Page,
  guard: StepGuard,
  target: TargetConfig,
  responses: NetworkFailure[],
): Promise<boolean> {
  try {
    await assertCheck(page, guard, target, responses, GUARD_TIMEOUT_MS);
    return true;
  } catch {
    return false;
  }
}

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

async function assertCheck(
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
  if (/^[#.\[*]/.test(target) || target.includes(">>")) {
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
  await clickLocator(page, page.getByText(value, { exact: false }).first(), showCursor);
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

/** The last target each page showed, with the URL then, so the step's screenshot can mark it. */
const shownTargets = new WeakMap<Page, { box: TargetBox; url: string }>();

async function rememberTarget(locator: Locator) {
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
function takeShownTarget(page: Page): TargetBox | undefined {
  const shown = shownTargets.get(page);
  shownTargets.delete(page);
  return shown && shown.url === page.url() ? shown.box : undefined;
}

async function showInView(locator: Locator, pace: RunPace) {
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

async function pause(ms: number) {
  if (ms <= 0) {
    return;
  }
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function captureScreenshot(
  page: Page,
  workDir: string,
  runId: string,
  index: number,
) {
  const name = `${String(index).padStart(3, "0")}.png`;
  const path = join(workDir, name);
  await page.screenshot({ path, fullPage: false, animations: "disabled" });
  const key = `runs/${runId}/${name}`;
  await uploadFile(key, path, "image/png");
  return key;
}

function makeAction(input: {
  index: number;
  type: TraceActionType;
  caseStepId: string;
  started: number;
  url: string;
  selector: string | null;
  candidates: string[];
  value: string | null;
  screenshot: string | null;
  ok: boolean;
  skipped?: boolean;
  error: string | null;
  suggestions?: LocatorSuggestion[];
  box?: TargetBox;
}): TraceAction {
  return {
    index: input.index,
    type: input.type,
    caseStepId: input.caseStepId,
    timestamp: new Date(input.started).toISOString(),
    durationMs: Date.now() - input.started,
    url: input.url,
    selector: input.selector,
    selectorCandidates: input.candidates,
    value: input.value,
    screenshot: input.screenshot,
    ok: input.ok,
    skipped: input.skipped ?? false,
    error: input.error,
    ...(input.suggestions && input.suggestions.length > 0 ? { suggestions: input.suggestions } : {}),
    ...(input.box ? { box: input.box } : {}),
  };
}

function actionTypeFor(intent: CaseSpecActionStep["intent"] | "branch"): TraceActionType {
  switch (intent) {
    case "navigate":
      return "goto";
    case "set":
      return "fill";
    case "choose":
      return "select";
    case "wait":
      return "wait";
    case "branch":
      return "if";
    case "assert":
      return "assert";
    default:
      return "click";
  }
}

/** A step's place in the run's video, in milliseconds from its start. */
function clipTimes(action: TraceAction, videoStartedAt: number | null) {
  const started = Date.parse(action.timestamp);
  if (videoStartedAt === null || Number.isNaN(started)) {
    return {};
  }
  const clipStartMs = Math.max(0, Math.round(started - videoStartedAt));
  return { clipStartMs, clipEndMs: clipStartMs + Math.max(0, Math.round(action.durationMs)) };
}

async function persistOutcome(input: {
  runId: string;
  actions: TraceAction[];
  traceKey: string;
  videoKey: string | null;
  videoStartedAt: number | null;
  status: "passed" | "failed" | "cancelled";
  finishedAt: Date;
  failingStepIndex: number | null;
  problemNote: string | null;
  consoleErrors: ConsoleError[];
  networkFailures: NetworkFailure[];
}) {
  // One transaction, so a crash between writes can't leave steps without their run status
  // (or a passed run without its artifacts). Ids are made here so every write can be batched.
  const screenshotIds = new Map<string, string>();
  const artifacts: Prisma.ArtifactCreateManyInput[] = [];
  for (const action of input.actions) {
    if (!action.screenshot || screenshotIds.has(action.screenshot)) {
      continue;
    }
    const id = randomUUID();
    screenshotIds.set(action.screenshot, id);
    artifacts.push({ id, runId: input.runId, kind: "screenshot", s3Key: action.screenshot, contentType: "image/png" });
  }
  if (input.videoKey) {
    artifacts.push({ runId: input.runId, kind: "video", s3Key: input.videoKey, contentType: "video/webm" });
  }
  artifacts.push({ runId: input.runId, kind: "trace_json", s3Key: input.traceKey, contentType: "application/json" });

  await prisma.$transaction([
    prisma.step.deleteMany({ where: { runId: input.runId } }),
    prisma.artifact.deleteMany({ where: { runId: input.runId } }),
    prisma.artifact.createMany({ data: artifacts }),
    prisma.step.createMany({
      data: input.actions.map((action) => ({
        runId: input.runId,
        index: action.index,
        intent: action.caseStepId ?? null,
        actionType: action.type,
        selector: action.selector,
        url: action.url,
        ok: action.ok,
        error: action.error,
        suggestions: action.suggestions ?? undefined,
        box: action.box ?? undefined,
        ...clipTimes(action, input.videoKey ? input.videoStartedAt : null),
        screenshotArtifactId: action.screenshot
          ? (screenshotIds.get(action.screenshot) ?? null)
          : null,
      })),
    }),
    prisma.run.update({
      where: { id: input.runId },
      data: {
        status: input.status,
        finishedAt: input.finishedAt,
        failingStepIndex: input.failingStepIndex,
        problemNote: input.problemNote,
        consoleErrors: input.consoleErrors,
        networkFailures: input.networkFailures,
      },
    }),
  ]);
}

function required(value: string | undefined, message: string) {
  if (!value?.trim()) {
    throw new Error(message);
  }
  return value;
}

function assumedFixtures(fixtures: { kind: string; label: string }[]) {
  const parts = fixtures
    .map((fixture) => {
      const kind = fixture.kind.trim();
      const label = fixture.label.trim();
      if (!kind && !label) {
        return "";
      }
      if (!kind || kind.toLowerCase() === "data") {
        return label;
      }
      if (!label) {
        return kind;
      }
      return `${kind} ${label}`;
    })
    .filter(Boolean);
  return {
    parts,
    note: parts.length ? `Assumed: ${parts.join("; ")}` : null,
  };
}

async function recordAssumedFixtures(
  actions: TraceAction[],
  spec: CaseSpec,
  page: Page,
) {
  const assumed = assumedFixtures(spec.setup?.fixtures ?? []);
  if (!assumed.note) {
    return;
  }
  const started = Date.now();
  actions.push(
    makeAction({
      index: actions.length,
      type: "setup",
      caseStepId: "setup",
      started,
      url: page.url(),
      selector: assumed.note,
      candidates: [],
      value: null,
      screenshot: null,
      ok: true,
      error: null,
    }),
  );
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

function readStringArray(value: unknown, fallback: string[]) {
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
