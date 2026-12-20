import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BrowserContext, type Page } from "playwright";
import { prisma } from "@witnessai/db";
import type { Prisma } from "@witnessai/db";
import { caseSpecSchema, resolveLoginPersona, shouldUseSavedLogin, isAnonymousPersona, activeGuard, cssViewport, guardLabel, isBranchStep, resolveRunViewport, traceSchema, type CaseSpec, type CaseSpecActionStep, type CaseSpecStep, type StepGuard, type LocatorSuggestion, type TargetBox, type TraceAction, type TraceActionType } from "@witnessai/schema";
import { openLoginCatalog, openSpecSecrets } from "@witnessai/schema/at-rest";
import { applyLoginRecipe, loadStorageState, persistStorageState, staleSessionSignInBase } from "./auth/recipes.js";
import { createCancelWatch, RunCancelledError } from "./cancel.js";
import { tryAcquirePersonaLock, type PersonaLock } from "./persona-lock.js";
import { DEFAULT_SELECTOR_PREFERENCE, LocatorNotFoundError } from "./locators.js";
import { installPointer } from "./pointer.js";
import { startScreencast } from "./screencast.js";
import { uploadFile, uploadJson } from "./s3.js";
import { scheduleSuiteRetry, syncSuiteRunStatus } from "./suite-run.js";
import { ORPHANED_RUN_NOTE } from "./reaper.js";
import { runPace } from "./pace.js";
import { leaseBrowser, type BrowserLease } from "./browser-pool.js";
import { executeStep } from "./run-steps.js";
import { answerDialogs, pause, shownTargets, takeShownTarget } from "./run-view.js";
import { assertCheck, executeExpect } from "./run-checks.js";
import { playwrightContextFromItem, readStringArray, type ConsoleError, type NetworkFailure, type TargetConfig } from "./run-config.js";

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
    answerDialogs(page);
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
    case "hover":
      return "hover";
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
