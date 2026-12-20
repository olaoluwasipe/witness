import { activeGuard, isBranchStep, type CaseSpec, type CaseSpecActionStep, type CaseSpecStep, type StepGuard } from "./case-spec";
import { looksLikeCssSelector, targetKindDef, type TargetKind } from "./target-kind";
import { resolveRunViewport, type ViewportItem } from "./viewport";
import { personaSlug, resolveLoginPersona, shouldUseSavedLogin, type LoginCatalog, type LoginRecipe } from "./login-recipe";

/**
 * Export cases as a Playwright test file. The output runs with `npx playwright test` and needs
 * nothing from Witness: locators fall back the way Witness does (test id, label, role, text), and
 * secret values come from environment variables instead of being written into the file.
 */
export type PlaywrightExportCase = { title: string; spec: CaseSpec };

export type PlaywrightExportInput = {
  product: string;
  baseUrl: string | null;
  cases: PlaywrightExportCase[];
  /** The product's saved logins. Only URLs and selectors are written; usernames and passwords come from env. */
  logins?: LoginCatalog;
  /** The product's viewport catalog (Target.viewport); cases run at the same size as in Witness. */
  viewports?: unknown;
};

type Ctx = {
  helpers: Set<string>;
  /** Playwright device names a viewport uses. */
  devices: Set<string>;
  secrets: Map<string, string>;
  files: Set<string>;
  notes: Set<string>;
  responses: boolean;
};

const str = (value: string) => JSON.stringify(value);

const ROLE_KINDS: Partial<Record<TargetKind, string>> = {
  button: "button",
  link: "link",
  checkbox: "checkbox",
  radio: "radio",
  switch: "switch",
  option: "option",
  listbox: "listbox",
  searchbox: "searchbox",
  list: "list",
  item: "listitem",
  table: "table",
  dialog: "dialog",
  form: "form",
  navigation: "navigation",
  tab: "tab",
};

/**
 * A locator expression (no `.first()`) for a target, the way Witness would look for it. `exact`
 * is the source of the exactness flag: "exact" inside a `pick` factory, else whole-name off.
 */
function locator(name: string, kind: TargetKind | undefined, ctx: Ctx, exact: "exact" | null = null): string {
  const role = kind ? ROLE_KINDS[kind] : undefined;
  const opt = exact ? `, { exact }` : "";
  const nameOpt = exact ? `{ name: ${str(name)}, exact }` : `{ name: ${str(name)} }`;
  const arg = exact ? `, exact` : "";
  if (role) {
    return `page.getByRole(${str(role)}, ${nameOpt})`;
  }
  switch (kind) {
    case "input":
    case "textbox":
    case "textarea":
    case "select":
    case "combobox":
    case "file":
      ctx.helpers.add("field");
      return `field(page, ${str(name)}${arg})`;
    case "placeholder":
      return `page.getByPlaceholder(${str(name)}${opt})`;
    case "label":
      return `page.getByText(${str(name)}, { exact: true })`;
    case "image":
      return `page.getByAltText(${str(name)}${opt})`;
    case "heading":
      return `page.getByRole("heading", ${nameOpt})`;
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return `page.getByRole("heading", { name: ${str(name)}, level: ${kind.slice(1)}${exact ? ", exact" : ""} })`;
    case "paragraph":
    case "code":
    case "text":
      return `page.getByText(${str(name)}${opt})`;
    default:
      ctx.helpers.add("find");
      return `find(page, ${str(name)}${arg})`;
  }
}

/** Count the way Witness does: visible elements only; a CSS selector as is, else the kind's elements containing the text. */
function countLocator(target: string, kind: TargetKind | undefined, ctx: Ctx): string {
  if (looksLikeCssSelector(target)) {
    return `page.locator(${str(target)}).filter({ visible: true })`;
  }
  const css = kind && kind !== "any" ? targetKindDef(kind).css : undefined;
  if (css) {
    return `page.locator(${str(css)}).filter({ hasText: ${str(target)}, visible: true })`;
  }
  return `${locator(target, kind, ctx)}.filter({ visible: true })`;
}

function stepKind(step: CaseSpecActionStep): TargetKind | undefined {
  if (step.as === "parent" || step.as === "child" || step.as === "any") {
    return undefined;
  }
  if (step.as) {
    return step.as;
  }
  if (step.intent === "set") return "textbox";
  if (step.intent === "choose") return "select";
  return undefined;
}

function envName(target: string, ctx: Ctx) {
  const base = `WITNESS_${target.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "SECRET"}`;
  let name = base;
  for (let n = 2; ctx.secrets.has(name) && ctx.secrets.get(name) !== target; n += 1) {
    name = `${base}_${n}`;
  }
  ctx.secrets.set(name, target);
  return name;
}

/** An awaited boolean expression for a check. */
function condition(check: StepGuard, ctx: Ctx): string {
  switch (check.kind) {
    case "visible_text":
      return check.texts
        .filter((text) => text.trim())
        .map((text) => {
          ctx.helpers.add("seen");
          return `(await seen(page, ${str(text)}).isVisible())`;
        })
        .join(" && ");
    case "field_or_text":
      ctx.helpers.add("shows");
      return `(await shows(${locator(check.target, undefined, ctx)}.first(), ${str(check.value)}))`;
    case "url":
      ctx.helpers.add("urlMatches");
      return `urlMatches(page.url(), ${str(check.value)}, ${str(check.match ?? "contains")})`;
    case "http_status":
      ctx.helpers.add("lastStatus");
      ctx.responses = true;
      return `lastStatus(responses, ${str(check.url)}, ${str(check.method ?? "")}) === ${check.status}`;
    case "element_count":
      return `(await ${countLocator(check.target, check.as, ctx)}.count()) === ${check.count}`;
  }
}

/** Statements that fail the test when a check doesn't hold. */
function expectation(check: CaseSpec["expects"][number], ctx: Ctx): string[] {
  switch (check.kind) {
    case "visible_text":
      return check.texts
        .filter((text) => text.trim())
        .map((text) => {
          ctx.helpers.add("seen");
          return `await expect(seen(page, ${str(text)})).toBeVisible();`;
        });
    case "field_or_text":
      ctx.helpers.add("shows");
      ctx.helpers.add("pick");
      return [
        `await expect.poll(async () => shows(await pick(page, (exact, page) => ${locator(check.target, undefined, ctx, "exact")}), ${str(check.value)})).toBe(true);`,
      ];
    case "url":
      ctx.helpers.add("urlMatches");
      return [
        `await expect.poll(() => urlMatches(page.url(), ${str(check.value)}, ${str(check.match ?? "contains")})).toBe(true);`,
      ];
    case "http_status":
      ctx.helpers.add("lastStatus");
      ctx.responses = true;
      return [
        `await expect.poll(() => lastStatus(responses, ${str(check.url)}, ${str(check.method ?? "")})).toBe(${check.status});`,
      ];
    case "element_count":
      return [`await expect(${countLocator(check.target, check.as, ctx)}).toHaveCount(${check.count});`];
    case "no_js_errors":
      return [`expect(errors, "JavaScript errors on the page").toEqual([]);`];
  }
}

function actionLines(step: CaseSpecActionStep, ctx: Ctx): string[] {
  const target = step.target?.trim() ?? "";
  const value = step.value ?? "";
  const at = () => {
    ctx.helpers.add("pick");
    return `(await pick(page, (exact, page) => ${locator(target, stepKind(step), ctx, "exact")}))`;
  };
  switch (step.intent) {
    case "navigate":
      return [`await page.goto(${str(step.route?.trim() || "/")});`];
    case "set": {
      if (!target) return [`// Skipped: "set" with no field.`];
      if (step.as === "file") {
        ctx.files.add(value);
        ctx.helpers.add("upload");
        ctx.helpers.add("find");
        return [`await upload(page, ${str(target)}, ${str(`files/${value}`)});`];
      }
      if (step.secret) {
        const name = envName(target, ctx);
        return [`await ${at()}.fill(process.env.${name} ?? "");`];
      }
      return [`await ${at()}.fill(${str(value)});`];
    }
    case "choose":
      if (!target) return [`// Skipped: "choose" with no field.`];
      ctx.helpers.add("choose");
      return [`await choose(page, ${at()}, ${str(value)});`];
    case "click":
      if (!target) return [`// Skipped: "click" with no target.`];
      ctx.helpers.add("click");
      return [`await click(page, ${at()});`];
    case "hover":
      if (!target) return [`// Skipped: "hover" with no target.`];
      return [`await ${at()}.hover();`];
    case "submit":
      if (target) {
        ctx.helpers.add("click");
        return [`await click(page, ${at()});`];
      }
      ctx.helpers.add("submit");
      return [`await submit(page);`];
    case "wait": {
      const raw = (step.value ?? step.target ?? "").trim();
      if (/^\d+$/.test(raw)) return [`await page.waitForTimeout(${Number(raw)});`];
      if (!target) return [`// Skipped: "wait" with nothing to wait for.`];
      return [`await ${at()}.waitFor({ state: "visible" });`];
    }
    case "assert":
      if (target && value) {
        ctx.helpers.add("shows");
        return [`await expect.poll(() => shows(${at()}, ${str(value)})).toBe(true);`];
      }
      if (target || value) {
        if (!target) ctx.helpers.add("seen");
        return [`await expect(${target ? at() : `seen(page, ${str(value)})`}).toBeVisible();`];
      }
      return [`// Skipped: "assert" with nothing to check.`];
  }
}

function indent(lines: string[], depth = 1) {
  return lines.map((line) => (line ? `${"  ".repeat(depth)}${line}` : line));
}

function stepLines(steps: CaseSpecStep[], ctx: Ctx): string[] {
  const out: string[] = [];
  for (const step of steps) {
    if (isBranchStep(step)) {
      out.push(`if (${condition(step.check, ctx)}) {`, ...indent(stepLines(step.then, ctx)));
      if (step.else.length > 0) {
        out.push(`} else {`, ...indent(stepLines(step.else, ctx)));
      }
      out.push(`}`);
      continue;
    }
    const lines = actionLines(step, ctx);
    const onlyIf = activeGuard(step.if);
    const unless = activeGuard(step.unless);
    if (onlyIf || unless) {
      const parts = [onlyIf ? condition(onlyIf, ctx) : null, unless ? `!(${condition(unless, ctx)})` : null].filter(Boolean);
      out.push(`if (${parts.join(" && ")}) {`, ...indent(lines), `}`);
    } else {
      out.push(...lines);
    }
  }
  return out;
}

const HELPERS: Record<string, string> = {
  signIn: `type Login = {
  loginUrl: string;
  username: string;
  password: string;
  usernameSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
  successSelector?: string;
};

const sessions = new Map<Login, Promise<Awaited<ReturnType<BrowserContext["storageState"]>>>>();

/** Sign in once per worker, the way Witness does, and reuse the session for every test that needs it. */
function session(browser: Browser, login: Login) {
  if (!sessions.has(login)) {
    sessions.set(login, (async () => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const loginUrl = new URL(login.loginUrl, BASE_URL).href;
      await page.goto(loginUrl);
      await loginField(page, login.usernameSelector, /^(e-?mail( address)?|user ?name|user ?id|login|user)$/i).fill(login.username);
      await loginField(page, login.passwordSelector, /^(password|passcode|current password)$/i).fill(login.password);
      const submit = login.submitSelector
        ? byNameOrSelector(page, login.submitSelector)
        : page
            .getByRole("button", { name: /^(sign[ -]?in|log[ -]?in|login|submit|continue)$/i })
            .or(page.locator('button[type="submit"], input[type="submit"]'));
      await submit.first().click();
      if (login.successSelector) {
        await page.locator(login.successSelector).first().waitFor({ state: "visible", timeout: 15_000 });
      } else {
        await page.waitForURL((url) => url.pathname !== new URL(loginUrl).pathname, { timeout: 15_000 }).catch(() => {
          throw new Error(\`Signing in at \${loginUrl} didn't leave the login page. Check the WITNESS_*_USERNAME and WITNESS_*_PASSWORD variables.\`);
        });
      }
      const state = await context.storageState();
      await context.close();
      return state;
    })());
  }
  return sessions.get(login)!;
}

function byNameOrSelector(page: Page, value: string): Locator {
  return /^[#.\\[*]/.test(value) || value.includes(">>") || value.startsWith("//")
    ? page.locator(value)
    : field(page, value).or(page.getByRole("button", { name: value }));
}

function loginField(page: Page, selector: string | undefined, names: RegExp): Locator {
  return (selector ? byNameOrSelector(page, selector) : page.getByLabel(names).or(page.getByPlaceholder(names))).first();
}`,
  pick: `const lastUsed = new WeakMap<Page, ElementHandle>();

/**
 * The element to use, the way Witness picks it: visible ones only, whole-name matches before
 * partial ones, and among several the one nearest the element the last step used ("Search" right
 * after filling a search field is that form's button). On a fresh page, one in the main content.
 */
async function pick(page: Page, make: (exact: boolean, scope: Page | Frame) => Locator): Promise<Locator> {
  // The page first, then its iframes (embedded forms, editors, payment fields).
  const scopes = (): Array<Page | Frame> => [page, ...page.frames().filter((frame) => frame !== page.mainFrame())];
  const shownIn = async () => {
    for (const scope of scopes()) {
      if ((await make(false, scope).filter({ visible: true }).count().catch(() => 0)) > 0) return scope;
    }
    return null;
  };
  let scope: Page | Frame | null = null;
  for (const until = Date.now() + 15_000; !(scope = await shownIn()) && Date.now() < until; ) await page.waitForTimeout(250);
  if (!scope) return make(false, page).first();
  for (const exact of [true, false]) {
    const matches = make(exact, scope).filter({ visible: true });
    const count = await matches.count();
    if (count === 0) continue;
    let index = 0;
    if (count > 1) {
      let last = lastUsed.get(page) ?? null;
      if (last && !(await last.evaluate((el) => el.isConnected).catch(() => false))) last = null;
      const scores = await matches.evaluateAll((els, last) => {
        const depth = (n: Node | null) => {
          let d = 0;
          for (; n && n.parentNode; n = n.parentNode) d++;
          return d;
        };
        if (!last) return els.map((el) => (el.closest("main, [role=main]") ? 1 : 0));
        const up = new Set<Node>();
        for (let n: Node | null = last; n; n = n.parentNode) up.add(n);
        return els.map((el) => {
          let n: Node | null = el;
          while (n && !up.has(n)) n = n.parentNode;
          return n ? depth(n) : 0;
        });
      }, last);
      index = scores.indexOf(Math.max(...scores));
    }
    const chosen = matches.nth(index);
    const handle = await chosen.elementHandle().catch(() => null);
    if (handle) lastUsed.set(page, handle);
    return chosen;
  }
  return make(false, scope).first();
}`,
  click: `/** Click, and if that starts a navigation, wait for the new page before the next step. */
async function click(page: Page, target: Locator) {
  let navigated = false;
  const onNavigate = (frame: Frame) => {
    if (frame === page.mainFrame()) navigated = true;
  };
  page.on("framenavigated", onNavigate);
  try {
    await target.click();
    for (const until = Date.now() + 400; !navigated && Date.now() < until; ) await page.waitForTimeout(50);
  } finally {
    page.off("framenavigated", onNavigate);
  }
  if (navigated) await page.waitForLoadState("domcontentloaded").catch(() => undefined);
}`,
  find: `/** Find something the way Witness does: test id, then role, label, placeholder, then text. */
function find(page: Page | Frame, name: string, exact = false): Locator {
  return page
    .getByTestId(name)
    .or(page.getByRole("button", { name, exact }))
    .or(page.getByRole("link", { name, exact }))
    .or(page.getByLabel(name, { exact }))
    .or(page.getByPlaceholder(name, { exact }))
    .or(page.getByText(name, { exact }));
}`,
  field: `const FILLABLE =
  'input:not([type="hidden"]), textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="searchbox"], [role="spinbutton"]';

/** A form field by its label, placeholder, or test id. A link or button with that label isn't a field. */
function field(page: Page | Frame, name: string, exact = false): Locator {
  return page
    .getByLabel(name, { exact })
    .and(page.locator(FILLABLE))
    .or(page.getByPlaceholder(name, { exact }))
    .or(page.getByRole("textbox", { name, exact }))
    .or(page.getByTestId(name));
}`,
  choose: `/** Pick an option in a native <select> or a custom dropdown. */
async function choose(page: Page, target: Locator, value: string) {
  if ((await target.evaluate((el) => el.tagName.toLowerCase())) === "select") {
    await target.selectOption({ label: value }).catch(() => target.selectOption(value));
    return;
  }
  await target.click();
  const option = page.getByRole("option", { name: value });
  if ((await option.count()) > 0) {
    await option.first().click();
    return;
  }
  // A dropdown you type into may list the option only once its text is typed.
  const input = (await target.evaluate((el) => el.matches("input"))) ? target : target.locator("input").first();
  if ((await input.count()) > 0 && (await input.isEditable().catch(() => false))) {
    await input.fill(value);
    if (await option.first().waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
      await option.first().click();
      return;
    }
  }
  await page.getByText(value).first().click();
}`,
  upload: `/** Upload into the file input with this label, or through the picker a button with this name opens. */
async function upload(page: Page, name: string, file: string) {
  const input = page.getByLabel(name).and(page.locator('input[type="file"]'));
  if ((await input.count()) > 0) {
    await input.first().setInputFiles(file);
    return;
  }
  const chooser = page.waitForEvent("filechooser");
  await find(page, name).first().click();
  await (await chooser).setFiles(file);
}`,
  submit: `/** Submit the form: its submit button if there is one, otherwise Enter. */
async function submit(page: Page) {
  const button = page.locator('button[type="submit"], input[type="submit"]').first();
  if (await button.isVisible().catch(() => false)) await button.click();
  else await page.keyboard.press("Enter");
}`,
  seen: `/** Text as Witness checks it: any visible copy, or a dropdown showing it as its chosen option. */
function seen(page: Page, text: string): Locator {
  return page
    .getByText(text)
    .or(page.locator("select").filter({ has: page.locator("option:checked", { hasText: text }) }))
    .filter({ visible: true })
    .first();
}`,
  shows: `/** A field holds the value, or an element's text contains it. */
async function shows(target: Locator, value: string) {
  const input = await target.inputValue({ timeout: 1000 }).catch(() => null);
  const text = await target.innerText({ timeout: 1000 }).catch(() => "");
  return input === value || text.includes(value);
}`,
  urlMatches: `function urlMatches(current: string, expected: string, match: "contains" | "equals") {
  const url = new URL(current);
  if (match === "equals") {
    return url.href === expected || url.pathname === expected || url.href.replace(/\\/$/, "") === expected.replace(/\\/$/, "");
  }
  return url.href.includes(expected) || url.pathname.includes(expected);
}`,
  lastStatus: `function lastStatus(responses: Array<{ url: string; method: string; status: number }>, url: string, method: string) {
  const hits = responses.filter((r) => r.url.includes(url) && (!method || r.method === method.toUpperCase()));
  return hits.at(-1)?.status ?? null;
}`,
};

function caseBlock(
  entry: PlaywrightExportCase & { unresolvedLogin?: string; unresolvedViewport?: string },
  ctx: Ctx,
): string[] {
  const local: Ctx = { ...ctx, responses: false };
  const body = stepLines(entry.spec.steps, local);
  const expects = entry.spec.expects.flatMap((check) => expectation(check, local));
  ctx.responses ||= local.responses;
  const wantsErrors = entry.spec.expects.some((check) => check.kind === "no_js_errors");
  const setup = entry.spec.setup;
  const lines: string[] = [];
  if (entry.unresolvedLogin) {
    lines.push(`// Witness signs in as "${entry.unresolvedLogin}" for this case, but the product has no saved login by that name.`);
  }
  if (entry.unresolvedViewport) {
    lines.push(`// Witness runs this at the "${entry.unresolvedViewport}" viewport, which the product no longer has.`);
  }
  for (const fixture of setup?.fixtures ?? []) {
    lines.push(`// Assumes: ${fixture.label || fixture.kind}`);
  }
  if (wantsErrors) {
    lines.push(`const errors: string[] = [];`, `page.on("pageerror", (error) => errors.push(error.message));`);
  }
  if (local.responses) {
    lines.push(
      `const responses: Array<{ url: string; method: string; status: number }> = [];`,
      `page.on("response", (r) => responses.push({ url: r.url(), method: r.request().method(), status: r.status() }));`,
    );
  }
  if (lines.length > 0) lines.push("");
  lines.push(...body);
  if (expects.length > 0) lines.push("", ...expects);
  return [`test(${str(entry.title)}, async ({ page }) => {`, ...indent(lines), `});`];
}

function envPrefix(persona: string) {
  return `WITNESS_${personaSlug(persona).toUpperCase().replace(/-/g, "_")}`;
}

/** The constant and `test.use` line for one saved login. Usernames and passwords come from env. */
function loginSetup(name: string, recipe: LoginRecipe, ctx: Ctx): { declare: string | null; use: string } {
  const prefix = envPrefix(name);
  if (recipe.kind !== "credentials") {
    const env = `${prefix}_STORAGE_STATE`;
    ctx.secrets.set(env, name);
    ctx.notes.add(`"${name}" is a stored session in Witness: save one with \`npx playwright codegen --save-storage=${personaSlug(name)}.json\` and set ${env} to its path.`);
    return { declare: null, use: `test.use({ storageState: process.env.${env} });` };
  }
  ctx.helpers.add("signIn");
  ctx.helpers.add("field");
  ctx.secrets.set(`${prefix}_USERNAME`, name);
  ctx.secrets.set(`${prefix}_PASSWORD`, name);
  const constant = `LOGIN_${prefix.slice("WITNESS_".length)}`;
  const fields = [
    `loginUrl: ${str(recipe.loginUrl)},`,
    `username: process.env.${prefix}_USERNAME ?? "",`,
    `password: process.env.${prefix}_PASSWORD ?? "",`,
    ...(["usernameSelector", "passwordSelector", "submitSelector", "successSelector"] as const)
      .filter((key) => recipe[key]?.trim())
      .map((key) => `${key}: ${str(recipe[key]!.trim())},`),
  ];
  return {
    declare: [`const ${constant}: Login = {`, ...indent(fields), `};`].join("\n"),
    use: `test.use({ storageState: async ({ browser }, use) => use(await session(browser, ${constant})) });`,
  };
}

/** `test.use` options for a viewport, as Witness opens the browser for it (always Chromium). */
function viewportUse(item: ViewportItem, ctx: Ctx): string {
  if (item.playwrightDevice) {
    ctx.devices.add(item.playwrightDevice);
    return deviceConstant(item.playwrightDevice);
  }
  const parts = [`viewport: { width: ${item.width}, height: ${item.height} }`];
  if (item.isMobile !== undefined) parts.push(`isMobile: ${item.isMobile}`);
  if (item.hasTouch !== undefined) parts.push(`hasTouch: ${item.hasTouch}`);
  if (item.deviceScaleFactor !== undefined) parts.push(`deviceScaleFactor: ${item.deviceScaleFactor}`);
  if (item.userAgent) parts.push(`userAgent: ${str(item.userAgent)}`);
  return `{ ${parts.join(", ")} }`;
}

function deviceConstant(device: string) {
  return device.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "") || "DEVICE";
}

export function playwrightSpec(input: PlaywrightExportInput): string {
  const ctx: Ctx = { helpers: new Set(), devices: new Set(), secrets: new Map(), files: new Set(), notes: new Set(), responses: false };
  const productViewport = resolveRunViewport(input.viewports);
  // Playwright refuses two tests with the same title in one file.
  const used = new Map<string, number>();
  const groups = new Map<
    string,
    { name: string; recipe: LoginRecipe | null; viewport: ViewportItem | null; tests: string[] }
  >();
  for (const entry of input.cases) {
    const count = (used.get(entry.title) ?? 0) + 1;
    used.set(entry.title, count);
    const title = count === 1 ? entry.title : `${entry.title} (${count})`;
    const setup = entry.spec.setup;
    const login = shouldUseSavedLogin(setup) ? resolveLoginPersona(input.logins ?? { personas: [] }, setup) : null;
    const unresolvedLogin =
      shouldUseSavedLogin(setup) && !login ? setup?.persona?.trim() || "the saved login" : undefined;
    let viewport: ViewportItem | null = null;
    let unresolvedViewport: string | undefined;
    if (setup?.viewport?.trim()) {
      try {
        const item = resolveRunViewport(input.viewports, setup.viewport);
        viewport = item.slug === productViewport.slug ? null : item;
      } catch {
        unresolvedViewport = setup.viewport.trim();
      }
    }
    const key = `${login ? personaSlug(login.name) : ""}|${viewport?.slug ?? ""}`;
    const group = groups.get(key) ?? { name: login?.name ?? "", recipe: login?.recipe ?? null, viewport, tests: [] };
    group.tests.push(caseBlock({ ...entry, title, unresolvedLogin, unresolvedViewport }, ctx).join("\n"));
    groups.set(key, group);
  }
  const declarations: string[] = [];
  const blocks: string[] = [];
  for (const group of groups.values()) {
    if (!group.recipe && !group.viewport) {
      blocks.push(...group.tests);
      continue;
    }
    const uses: string[] = [];
    const titles: string[] = [];
    if (group.recipe) {
      const setup = loginSetup(group.name, group.recipe, ctx);
      if (setup.declare && !declarations.includes(setup.declare)) declarations.push(setup.declare);
      uses.push(setup.use);
      titles.push(`Signed in as ${group.name}`);
    }
    if (group.viewport) {
      uses.push(`test.use(${viewportUse(group.viewport, ctx)});`);
      titles.push(`On ${group.viewport.name}`);
    }
    const inner = [...uses, "", group.tests.join("\n\n")].join("\n").split("\n");
    blocks.push([`test.describe(${str(titles.join(", "))}, () => {`, ...indent(inner), `});`].join("\n"));
  }
  const productUse = viewportUse(productViewport, ctx);
  const header = [`// Exported from Witness: ${input.product}`, `// Run: npx playwright test <this file>   (set BASE_URL to test another environment)`];
  if (ctx.secrets.size > 0) {
    header.push(`// Secrets are read from the environment: ${[...ctx.secrets.keys()].join(", ")}`);
  }
  if (ctx.files.size > 0) {
    header.push(`// Uploads expect these in ./files: ${[...ctx.files].join(", ")}`);
  }
  for (const note of ctx.notes) {
    header.push(`// ${note}`);
  }
  const imports = [
    "test",
    "expect",
    ...(ctx.devices.size > 0 ? ["devices"] : []),
    ...(ctx.helpers.has("signIn") ? ["type Browser", "type BrowserContext"] : []),
    ...(ctx.helpers.has("pick") ? ["type ElementHandle"] : []),
    ...(ctx.helpers.has("click") || ctx.helpers.has("pick") ? ["type Frame"] : []),
    ...(ctx.helpers.size > 0 ? ["type Locator", "type Page"] : []),
  ];
  const helpers = Object.keys(HELPERS)
    .filter((name) => ctx.helpers.has(name))
    .map((name) => HELPERS[name]!);
  const parts = [
    header.join("\n"),
    `import { ${imports.join(", ")} } from "@playwright/test";`,
    `const BASE_URL = process.env.BASE_URL ?? ${str(input.baseUrl ?? "http://localhost:3000")};`,
    ...(ctx.devices.size > 0
      ? [
          [
            "// Witness runs every device in Chromium, so these drop the device's own browser.",
            ...[...ctx.devices].map(
              (device) => `const { defaultBrowserType: _${deviceConstant(device).toLowerCase()}, ...${deviceConstant(device)} } = devices[${str(device)}];`,
            ),
          ].join("\n"),
        ]
      : []),
    productUse.startsWith("{ ")
      ? `test.use({ baseURL: BASE_URL, ${productUse.slice(2)});`
      : `test.use({ ...${productUse}, baseURL: BASE_URL });`,
    [
      "// Confirm boxes (\"Delete this?\") are answered OK, as Witness does; Playwright would cancel them.",
      `test.beforeEach(({ page }) => { page.on("dialog", (dialog) => void dialog.accept()); });`,
    ].join("\n"),
    ...declarations,
    ...blocks,
    ...helpers,
  ];
  return `${parts.join("\n\n")}\n`;
}

export function playwrightFileName(title: string) {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${slug || "witness"}.spec.ts`;
}
