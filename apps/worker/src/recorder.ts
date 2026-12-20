import { Worker } from "bullmq";
import { Redis } from "ioredis";
import type { BrowserContext, ElementHandle, FileChooser, Frame, Page } from "playwright";
import { prisma } from "@witnessai/db";
import {
  clickStep,
  cssViewport,
  isAnonymousPersona,
  isTextField,
  caseSpecSchema,
  isBranchStep,
  RECORD_IDLE_MS,
  RECORD_MAX_MS,
  RECORD_QUEUE,
  recordCommandSchema,
  recordCommandsKey,
  recordedKind,
  recordEventsKey,
  recordScreencastId,
  recordSessionKey,
  resolveLoginPersona,
  resolveRunViewport,
  opensOptionList,
  setStep,
  shouldUseSavedLogin,
  slackReason,
  shouldReplaceLast,
  type CasePromptActionStep,
  type RecordCommand,
  type RecordedElement,
  type RecordEvent,
  type RecordJobData,
  type TargetKind,
} from "@witnessai/schema";
import { openLoginCatalog, openSpecSecrets } from "@witnessai/schema/at-rest";
import { applyLoginRecipe, loadStorageState } from "./auth/recipes.js";
import { leaseBrowser, type BrowserLease } from "./browser-pool.js";
import { DEFAULT_SELECTOR_PREFERENCE, resolveLocator } from "./locators.js";
import { tryAcquirePersonaLock, type PersonaLock } from "./persona-lock.js";
import { startScreencast } from "./screencast.js";
import { playwrightContextFromItem, targetConfigFor } from "./run-config.js";
import { executeStep } from "./run-steps.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { downloadToFile, isMissingObject, listProductFiles, productFileKey } from "./s3.js";
import { resolveTargetUrl } from "./urls.js";
import { HIGHLIGHTED_OPTION } from "./page-scripts.js";
import { answerDialogs } from "./run-view.js";

const EVENTS_TTL_S = 60 * 60;
/** How long naming an element may wait for its locator; recording should feel immediate. */
const NAME_TIMEOUT_MS = 2_500;

/**
 * Reads the element at a point (or the focused one) in the page. A plain string, not a function:
 * tsx adds helpers to compiled functions that don't exist in the browser.
 */
const INSPECT = String.raw`(function (arg) {
  var INTERACTIVE = 'a[href],button,input,select,textarea,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=option],[role=combobox],[contenteditable=""],[contenteditable=true]';
  function clean(t) { return (t || "").replace(/\s+/g, " ").trim(); }
  function nameOf(el) {
    var tag = el.tagName.toLowerCase();
    var n = el.getAttribute("aria-label");
    if (!n) {
      var ids = el.getAttribute("aria-labelledby");
      if (ids) n = ids.split(/\s+/).map(function (id) { var x = document.getElementById(id); return x ? x.innerText : ""; }).join(" ");
    }
    if (!n && (tag === "input" || tag === "select" || tag === "textarea")) {
      if (el.labels && el.labels.length) n = el.labels[0].innerText;
      if (!n && tag === "input" && /^(button|submit|reset)$/.test(el.type)) n = el.value;
      if (!n) n = el.getAttribute("placeholder");
    }
    if (!n) n = el.innerText;
    if (!n) { var img = el.querySelector && el.querySelector("img[alt]"); if (img) n = img.alt; }
    if (!n) n = el.getAttribute("title");
    n = clean(n);
    return n && n.length <= 60 ? n : null;
  }
  var el;
  if (arg.focused) {
    el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
  } else {
    el = document.elementFromPoint(arg.x, arg.y);
    if (!el) return null;
  }
  var picked = arg.focused ? el : (el.closest(INTERACTIVE) || el);
  var target = picked;
  if (target.tagName.toLowerCase() === "label" && target.control) target = target.control;
  window.__witnessPick = target;
  var tag = target.tagName.toLowerCase();
  var text = clean(el.innerText || el.textContent);
  if (text.length > 120) text = clean((el.innerText || "").split("\n")[0]);
  return {
    tag: tag,
    role: target.getAttribute("role"),
    inputType: tag === "input" ? (target.getAttribute("type") || "text").toLowerCase() : null,
    name: nameOf(target) || (target !== picked ? nameOf(picked) : null),
    testId: target.getAttribute("data-testid") || target.getAttribute("data-test") || null,
    options: tag === "select" ? Array.prototype.map.call(target.options, function (o) { return clean(o.text); }) : undefined,
    popup: target.getAttribute("aria-haspopup"),
    value: "value" in target ? String(target.value) : null,
    text: text && text.length <= 120 ? text : null
  };
})`;

/**
 * True when a locator found the element that was clicked (or a part of it). Built with
 * `new Function` so it reaches the browser as written (locator.evaluate treats a string as an
 * expression, and tsx rewrites compiled functions).
 */
// eslint-disable-next-line no-new-func
const sameAsPick = new Function(
  "el",
  `var pick = window.__witnessPick;
  if (!pick) return false;
  if (el === pick || pick.contains(el)) return true;
  return el.contains(pick) && el.querySelectorAll("a,button,input,select,textarea").length <= 1;`,
) as (element: Element) => boolean;

/** An iframe's border widths, where its content starts inside its box (built at runtime, see INSPECT). */
// eslint-disable-next-line no-new-func
const FRAME_INSET = new Function("el", "return [el.clientLeft, el.clientTop];") as (el: Element) => [number, number];

/** Where a frame's content starts in the top page's viewport, or null if it isn't showing. */
async function frameOrigin(frame: Frame): Promise<{ x: number; y: number } | null> {
  const owner = await frame.frameElement().catch(() => null);
  if (!owner) return null;
  const box = await owner.boundingBox();
  if (!box) return null;
  const inset = await owner.evaluate(FRAME_INSET).catch(() => null);
  return { x: box.x + (inset?.[0] ?? 0), y: box.y + (inset?.[1] ?? 0) };
}

type Session = {
  targetId: string;
  route: string;
  persona: string;
  viewport: string;
  userId: string;
  /** Re-recording a saved case: replay its steps before `fromStepId` ("" = all), then record. */
  caseId: string;
  fromStepId: string;
};

/** Reads a file input's label (or aria-label, or test id) in the page; built at runtime (see INSPECT). */
const FILE_INPUT_NAME = new Function(
  "el",
  `var label = (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute("aria-label") || "";
   return { name: label.replace(/\\s+/g, " ").trim() || null, testId: el.getAttribute("data-testid") };`,
) as (el: Element) => { name: string | null; testId: string | null };

class Recording {
  private lastStep: CasePromptActionStep | undefined;
  /** The file picker the last click opened, waiting for a test file. */
  private chooser: FileChooser | null = null;
  private upload: { target: string } | null = null;
  private focused: { element: RecordedElement; target: string } | null = null;
  private openSelect: { target: string } | null = null;
  /** A page-drawn dropdown the last click opened; the next click on an option records `choose`. */
  private openList: { target: string; kind: TargetKind | undefined } | null = null;
  private lastUrl = "";

  constructor(
    private readonly page: Page,
    private readonly baseUrl: string,
    private readonly preference: string[],
    private readonly emit: (event: RecordEvent) => Promise<void>,
    private readonly targetId: string,
  ) {
    page.on("filechooser", (chooser) => {
      this.chooser = chooser;
    });
  }

  /**
   * A click opened a file picker. Name the step after the file input when it has a label that
   * finds it, else after what was clicked (runs click it and use the picker), and offer the
   * product's test files.
   */
  private async offerFiles(clicked: string | null) {
    const chooser = this.chooser!;
    const input = await chooser.element().evaluate(FILE_INPUT_NAME).catch(() => ({ name: null, testId: null }));
    let target: string | null = null;
    for (const candidate of [input.name, input.testId]) {
      if (!candidate) continue;
      const found = await resolveLocator(this.page, candidate, this.preference, "fill", "file", {
        timeoutMs: NAME_TIMEOUT_MS,
      }).catch(() => null);
      if (found) {
        target = candidate;
        break;
      }
    }
    target ??= clicked;
    if (!target) {
      this.chooser = null;
      await this.emit({ kind: "error", message: "That opened a file picker, but it has no label to name it by." });
      return;
    }
    this.upload = { target };
    await this.emit({ kind: "files", target, files: await listProductFiles(this.targetId) });
  }

  /**
   * The element at a point (or the focused one). When that's an iframe, look inside it, at the
   * same point less the frame's offset, so embedded forms record like the page's own.
   */
  private async inspect(arg: { x: number; y: number } | { focused: true }) {
    let frame: Frame = this.page.mainFrame();
    let element: RecordedElement | null = null;
    for (let depth = 0; depth < 4; depth += 1) {
      let point: typeof arg = arg;
      if (depth > 0 && "x" in arg) {
        const origin = await frameOrigin(frame);
        if (!origin) return element;
        point = { x: arg.x - origin.x, y: arg.y - origin.y };
      }
      element = (await frame.evaluate(`(${INSPECT})(${JSON.stringify(point)})`)) as RecordedElement | null;
      if (!element || (element.tag !== "iframe" && element.tag !== "frame")) {
        return element;
      }
      const handle = (await frame.evaluateHandle("window.__witnessPick")).asElement() as ElementHandle | null;
      const child = handle ? await handle.contentFrame() : null;
      if (!child) return element;
      frame = child;
    }
    return element;
  }

  /** A target that finds this element when the case runs: its name, else its test id. */
  private async nameTarget(element: RecordedElement): Promise<{ target: string | null; note?: string }> {
    const kind: TargetKind = recordedKind(element) ?? "any";
    const mode = isTextField(element) || kind === "select" ? "fill" : "click";
    const candidates = [element.name, element.testId].filter((item): item is string => Boolean(item));
    for (const candidate of candidates) {
      try {
        const found = await resolveLocator(this.page, candidate, this.preference, mode, kind, {
          timeoutMs: NAME_TIMEOUT_MS,
        });
        if (await found.locator.first().evaluate(sameAsPick, undefined, { timeout: NAME_TIMEOUT_MS }).catch(() => false)) {
          return { target: candidate };
        }
      } catch {
        /* try the next name */
      }
    }
    if (candidates[0]) {
      return { target: candidates[0], note: "Another element matches this name first; check this step." };
    }
    return { target: null };
  }

  private async record(step: CasePromptActionStep, note?: string) {
    if (shouldReplaceLast(this.lastStep, step)) {
      await this.emit({ kind: "replace", step });
    } else {
      await this.emit({ kind: "step", step, ...(note ? { note } : {}) });
    }
    this.lastStep = step;
  }

  private point(x: number, y: number) {
    const size = this.page.viewportSize() ?? { width: 1280, height: 800 };
    return { x: Math.round(x * size.width), y: Math.round(y * size.height) };
  }

  private async settle() {
    await this.page.waitForLoadState("domcontentloaded", { timeout: 4_000 }).catch(() => undefined);
    await this.page.waitForTimeout(250);
  }

  async reportUrl() {
    const url = this.page.url();
    if (url !== this.lastUrl) {
      this.lastUrl = url;
      await this.emit({ kind: "status", status: "ready", url });
    }
  }

  /** After replaying saved steps, the page is wherever they left it. */
  noteReplayed() {
    this.focused = null;
    this.lastStep = undefined;
  }

  async open(route: string) {
    await this.page.goto(resolveTargetUrl(this.baseUrl, route), { waitUntil: "load" });
    await this.record({ intent: "navigate", route });
    this.focused = null;
  }

  /** Re-read the focused field after typing and record its whole value. */
  private async recordTyping() {
    const element = await this.inspect({ focused: true });
    if (!element || !isTextField(element)) {
      return false;
    }
    let target = this.focused?.target ?? null;
    if (!target || this.focused?.element.name !== element.name) {
      target = (await this.nameTarget(element)).target;
    }
    if (!target) {
      await this.emit({ kind: "error", message: "This field has no label or placeholder to name it by." });
      return true;
    }
    this.focused = { element, target };
    await this.record(setStep(element, target, element.value ?? ""));
    return true;
  }

  async handle(command: RecordCommand) {
    switch (command.type) {
      case "click": {
        const at = this.point(command.x, command.y);
        const element = await this.inspect(at);
        if (!element) {
          return;
        }
        const named = await this.nameTarget(element);
        const list = this.openList;
        this.openList = null;
        if (list) {
          if (element.role === "option" && element.name) {
            await this.page.mouse.click(at.x, at.y);
            await this.record({ intent: "choose", target: list.target, value: element.name });
            await this.settle();
            return;
          }
          // The list was opened but nothing in it was picked: keep the click that opened it.
          await this.record({ intent: "click", target: list.target, ...(list.kind ? { as: list.kind } : {}) });
        }
        if (opensOptionList(element) && named.target) {
          await this.page.mouse.click(at.x, at.y);
          this.focused = isTextField(element) ? { element, target: named.target } : null;
          this.openList = { target: named.target, kind: element.tag === "button" || element.role === "button" ? "button" : undefined };
          await this.settle();
          return;
        }
        if (element.tag === "select") {
          // A native select's menu isn't part of the streamed page; the workbench shows the options.
          if (named.target) {
            this.openSelect = { target: named.target };
            await this.emit({ kind: "options", target: named.target, options: element.options ?? [] });
          }
          return;
        }
        this.chooser = null;
        await this.page.mouse.click(at.x, at.y);
        await this.page.waitForTimeout(150);
        if (this.chooser) {
          this.focused = null;
          await this.offerFiles(named.target);
          return;
        }
        this.focused = isTextField(element) && named.target ? { element, target: named.target } : null;
        const step = clickStep(element, named.target);
        if (step) {
          await this.record(step, named.note);
        } else if (!named.target && !isTextField(element)) {
          await this.emit({ kind: "error", message: "Clicked, but that element has no name to record. Click its label or text." });
        }
        await this.settle();
        return;
      }
      case "hover": {
        const at = this.point(command.x, command.y);
        const element = await this.inspect(at);
        if (!element) return;
        const named = await this.nameTarget(element);
        if (!named.target) {
          await this.emit({ kind: "error", message: "Nothing with a name to hover there. Point at the menu's label." });
          return;
        }
        await this.page.mouse.move(at.x, at.y);
        this.focused = null;
        this.openList = null;
        await this.record({ intent: "hover", target: named.target }, named.note);
        await this.page.waitForTimeout(250);
        return;
      }
      case "check": {
        const element = await this.inspect(this.point(command.x, command.y));
        const text = element?.text ?? element?.name;
        if (!text) {
          await this.emit({ kind: "error", message: "No short text there to check. Pick a heading, message, or label." });
          return;
        }
        await this.record({ intent: "assert", target: text });
        return;
      }
      case "type": {
        await this.page.keyboard.type(command.text);
        if (!(await this.recordTyping())) {
          await this.emit({ kind: "error", message: "Click a field first, then type." });
        }
        return;
      }
      case "press": {
        if (command.key === "Enter" && this.openList) {
          // Enter picks the highlighted option: read which before pressing it.
          const list = this.openList;
          const option = (await this.page.evaluate(HIGHLIGHTED_OPTION).catch(() => null)) as string | null;
          await this.page.keyboard.press("Enter");
          if (option) {
            this.openList = null;
            this.focused = null;
            await this.record({ intent: "choose", target: list.target, value: option });
            await this.settle();
          } else {
            await this.emit({ kind: "error", message: "Couldn't tell which option Enter picked. Click the option instead." });
          }
          return;
        }
        await this.page.keyboard.press(command.key);
        if (command.key === "Backspace") {
          await this.recordTyping();
        } else if (command.key === "Enter" && this.focused) {
          this.focused = null;
          await this.record({ intent: "submit" });
          await this.settle();
        } else if (command.key === "Tab") {
          this.focused = null;
        }
        return;
      }
      case "choose": {
        if (!this.openSelect) {
          await this.emit({ kind: "error", message: "Click a dropdown first." });
          return;
        }
        const found = await resolveLocator(this.page, this.openSelect.target, this.preference, "fill", "select");
        await found.locator.first().selectOption({ label: command.value });
        await this.record({ intent: "choose", target: this.openSelect.target, value: command.value, as: "select" });
        this.openSelect = null;
        await this.settle();
        return;
      }
      case "upload": {
        const chooser = this.chooser;
        if (!chooser || !this.upload) {
          await this.emit({ kind: "error", message: "Click the upload field or button first." });
          return;
        }
        const dir = await mkdtemp(join(tmpdir(), "witness-upload-"));
        try {
          const { key, name } = productFileKey(this.targetId, command.name);
          const dest = join(dir, name);
          await downloadToFile(key, dest).catch((error) => {
            throw isMissingObject(error) ? new Error(`No test file "${command.name}" on this product`) : error;
          });
          await chooser.setFiles(dest);
          await this.record({ intent: "set", target: this.upload.target, value: name, as: "file" });
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
        this.chooser = null;
        this.upload = null;
        await this.settle();
        return;
      }
      case "goto": {
        await this.open(command.route);
        return;
      }
      case "scroll": {
        await this.page.mouse.wheel(0, command.dy);
        return;
      }
      case "stop":
        return;
    }
  }
}

/**
 * Run a saved case's steps before `fromStepId` with the run engine, so recording starts where the
 * case had got to. A step that fails ends the replay there: recording picks up from that step.
 */
async function replaySavedSteps(
  page: Page,
  target: Parameters<typeof targetConfigFor>[0],
  caseId: string,
  fromStepId: string | null,
  emit: (event: RecordEvent) => Promise<void>,
) {
  const saved = await prisma.case.findFirst({ where: { id: caseId, targetId: target.id }, select: { spec: true } });
  if (!saved?.spec) {
    throw new Error("That case is no longer on this product");
  }
  const steps = openSpecSecrets(caseSpecSchema.parse(saved.spec)).steps;
  const until = fromStepId ? steps.findIndex((step) => step.id === fromStepId) : steps.length;
  if (until < 0) {
    throw new Error("That step is no longer in the case; reopen it and try again");
  }
  const kept = steps.slice(0, until);
  if (kept.some((step) => isBranchStep(step))) {
    throw new Error("Re-recording after an If/else block isn't supported yet; pick an earlier step");
  }
  await emit({ kind: "status", status: "replaying" });
  const config = targetConfigFor(target);
  const workDir = await mkdtemp(join(tmpdir(), "witness-rerecord-"));
  try {
    for (const [index, step] of kept.entries()) {
      if (isBranchStep(step)) {
        continue;
      }
      try {
        await executeStep(page, step, config, workDir);
      } catch (error) {
        const reason = error instanceof Error ? slackReason(error.message.split("\n")[0] ?? "").replace(/\.$/, "") : "it failed";
        await emit({
          kind: "replayed",
          untilStepId: step.id,
          count: index,
          message: `Step ${index + 1} failed on replay (${reason}). Record it again from here.`,
        });
        return;
      }
    }
    await emit({ kind: "replayed", untilStepId: fromStepId, count: kept.length });
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function runRecording(sessionId: string) {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", { maxRetriesPerRequest: null });
  const eventsKey = recordEventsKey(sessionId);
  const emit = async (event: RecordEvent) => {
    await redis.multi().rpush(eventsKey, JSON.stringify(event)).expire(eventsKey, EVENTS_TTL_S).exec();
  };

  let lease: BrowserLease | undefined;
  let context: BrowserContext | undefined;
  let lock: PersonaLock | null = null;
  let stopScreencast: () => Promise<void> = async () => undefined;
  try {
    const session = (await redis.hgetall(recordSessionKey(sessionId))) as Partial<Session>;
    if (!session.targetId) {
      return;
    }
    const target = await prisma.target.findUnique({ where: { id: session.targetId } });
    if (!target) {
      await emit({ kind: "status", status: "ended", message: "Product not found" });
      return;
    }
    await emit({ kind: "status", status: "starting" });

    const persona = session.persona?.trim() || undefined;
    const catalog = openLoginCatalog(target.loginRecipe);
    // Same login rules as a run of the saved case (setup.persona).
    const setup = { persona };
    if (shouldUseSavedLogin(setup) && !isAnonymousPersona(persona) && !resolveLoginPersona(catalog, setup)) {
      throw new Error(`No login named "${persona}" on this product`);
    }
    const resolved = shouldUseSavedLogin(setup) ? resolveLoginPersona(catalog, setup) : null;
    if (resolved) {
      lock = await tryAcquirePersonaLock(target.id, resolved.name);
      if (!lock) {
        throw new Error(`The "${resolved.name}" login is in use by a run. Try again when it finishes.`);
      }
    }
    const storedState = resolved ? await loadStorageState(resolved.recipe) : undefined;
    const viewportItem = resolveRunViewport(target.viewport, session.viewport || null);
    lease = await leaseBrowser(0);
    context = await lease.browser.newContext({
      ...playwrightContextFromItem(viewportItem),
      viewport: cssViewport(viewportItem),
      timezoneId: target.timezone,
      ...(storedState ? { storageState: storedState } : {}),
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    answerDialogs(page);
    stopScreencast = await startScreencast(page, recordScreencastId(sessionId));
    const preference = Array.isArray(target.selectorPreference)
      ? (target.selectorPreference as string[])
      : DEFAULT_SELECTOR_PREFERENCE;
    if (resolved && !storedState) {
      await applyLoginRecipe(
        page,
        context,
        resolved.recipe,
        { id: target.id, baseUrl: target.baseUrl, selectorPreference: preference },
        resolved.name,
      );
    }

    const recording = new Recording(page, target.baseUrl, preference, emit, target.id);
    if (session.caseId) {
      await replaySavedSteps(page, target, session.caseId, session.fromStepId || null, emit);
      recording.noteReplayed();
    } else {
      await recording.open(session.route || "/");
    }
    await recording.reportUrl();

    const started = Date.now();
    let lastCommand = Date.now();
    for (;;) {
      if (Date.now() - started > RECORD_MAX_MS || Date.now() - lastCommand > RECORD_IDLE_MS) {
        await emit({ kind: "status", status: "ended", message: "Recording stopped after a while without activity." });
        break;
      }
      const popped = await redis.blpop(recordCommandsKey(sessionId), 5);
      if (!popped) {
        continue;
      }
      lastCommand = Date.now();
      const parsed = recordCommandSchema.safeParse(JSON.parse(popped[1]));
      if (!parsed.success) {
        continue;
      }
      if (parsed.data.type === "stop") {
        await emit({ kind: "status", status: "ended" });
        break;
      }
      try {
        await recording.handle(parsed.data);
      } catch (error) {
        await emit({ kind: "error", message: error instanceof Error ? error.message.split("\n")[0]! : "That action failed" });
      }
      await recording.reportUrl().catch(() => undefined);
    }
  } catch (error) {
    await emit({
      kind: "status",
      status: "ended",
      message: error instanceof Error ? error.message.split("\n")[0] : "Recording failed",
    }).catch(() => undefined);
  } finally {
    await stopScreencast().catch(() => undefined);
    await context?.close().catch(() => undefined);
    await lease?.release().catch(() => undefined);
    await lock?.release().catch(() => undefined);
    await redis.hset(recordSessionKey(sessionId), "ended", "1").catch(() => undefined);
    await redis.del(recordCommandsKey(sessionId)).catch(() => undefined);
    await redis.quit().catch(() => undefined);
  }
}

/** Recordings have their own queue and slots, so they never wait behind (or block) runs. */
export function startRecorder(connection: Redis) {
  const parsed = Number.parseInt(process.env.WITNESS_RECORD_CONCURRENCY ?? "2", 10);
  const worker = new Worker<RecordJobData>(
    RECORD_QUEUE,
    async (job) => {
      await runRecording(job.data.sessionId);
    },
    {
      connection,
      concurrency: Number.isFinite(parsed) && parsed > 0 ? parsed : 2,
      // A recording holds its job for up to RECORD_MAX_MS.
      lockDuration: 60_000,
    },
  );
  worker.on("failed", (job, error) => console.error(`recording failed: ${job?.data.sessionId ?? "unknown"}`, error));
  return worker;
}
