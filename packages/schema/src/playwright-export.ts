import { activeGuard, isBranchStep, type CaseSpec, type CaseSpecActionStep, type CaseSpecStep, type StepGuard } from "./case-spec";
import { targetKindDef, type TargetKind } from "./target-kind";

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
};

type Ctx = {
  helpers: Set<string>;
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

/** A locator expression (no `.first()`) for a target, the way Witness would look for it. */
function locator(name: string, kind: TargetKind | undefined, ctx: Ctx): string {
  const role = kind ? ROLE_KINDS[kind] : undefined;
  if (role) {
    return `page.getByRole(${str(role)}, { name: ${str(name)} })`;
  }
  switch (kind) {
    case "input":
    case "textbox":
    case "textarea":
    case "select":
    case "combobox":
    case "file":
      ctx.helpers.add("field");
      return `field(page, ${str(name)})`;
    case "placeholder":
      return `page.getByPlaceholder(${str(name)})`;
    case "label":
      return `page.getByText(${str(name)}, { exact: true })`;
    case "image":
      return `page.getByAltText(${str(name)})`;
    case "heading":
      return `page.getByRole("heading", { name: ${str(name)} })`;
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return `page.getByRole("heading", { name: ${str(name)}, level: ${kind.slice(1)} })`;
    case "paragraph":
    case "code":
    case "text":
      return `page.getByText(${str(name)})`;
    default:
      ctx.helpers.add("find");
      return `find(page, ${str(name)})`;
  }
}

/** Count the way Witness does: a CSS selector as is, else the kind's elements containing the text. */
function countLocator(target: string, kind: TargetKind | undefined, ctx: Ctx): string {
  if (/^[#.\[*]/.test(target) || target.includes(">>")) {
    return `page.locator(${str(target)})`;
  }
  const css = kind && kind !== "any" ? targetKindDef(kind).css : undefined;
  if (css) {
    return `page.locator(${str(css)}).filter({ hasText: ${str(target)} })`;
  }
  return locator(target, kind, ctx);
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
        .map((text) => `(await page.getByText(${str(text)}).first().isVisible())`)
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
        .map((text) => `await expect(page.getByText(${str(text)}).first()).toBeVisible();`);
    case "field_or_text":
      ctx.helpers.add("shows");
      return [
        `await expect.poll(() => shows(${locator(check.target, undefined, ctx)}.first(), ${str(check.value)})).toBe(true);`,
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
  const at = () => `${locator(target, stepKind(step), ctx)}.first()`;
  switch (step.intent) {
    case "navigate":
      return [`await page.goto(${str(step.route?.trim() || "/")});`];
    case "set": {
      if (!target) return [`// Skipped: "set" with no field.`];
      if (step.as === "file") {
        ctx.files.add(value);
        return [`await ${at()}.setInputFiles(${str(`files/${value}`)});`];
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
      return [`await ${at()}.click();`];
    case "submit":
      if (target) return [`await ${at()}.click();`];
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
        return [`await expect(${target ? at() : `page.getByText(${str(value)}).first()`}).toBeVisible();`];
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
  find: `/** Find something the way Witness does: test id, then role, label, placeholder, then text. */
function find(page: Page, name: string): Locator {
  return page
    .getByTestId(name)
    .or(page.getByRole("button", { name }))
    .or(page.getByRole("link", { name }))
    .or(page.getByLabel(name))
    .or(page.getByPlaceholder(name))
    .or(page.getByText(name));
}`,
  field: `/** A form field by its label, placeholder, or test id. */
function field(page: Page, name: string): Locator {
  return page
    .getByLabel(name)
    .or(page.getByPlaceholder(name))
    .or(page.getByRole("textbox", { name }))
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
  await ((await option.count()) > 0 ? option.first() : page.getByText(value).first()).click();
}`,
  submit: `/** Submit the form: its submit button if there is one, otherwise Enter. */
async function submit(page: Page) {
  const button = page.locator('button[type="submit"], input[type="submit"]').first();
  if (await button.isVisible().catch(() => false)) await button.click();
  else await page.keyboard.press("Enter");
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

function caseBlock(entry: PlaywrightExportCase, ctx: Ctx): string[] {
  const local: Ctx = { ...ctx, responses: false };
  const body = stepLines(entry.spec.steps, local);
  const expects = entry.spec.expects.flatMap((check) => expectation(check, local));
  ctx.responses ||= local.responses;
  const wantsErrors = entry.spec.expects.some((check) => check.kind === "no_js_errors");
  const setup = entry.spec.setup;
  const lines: string[] = [];
  if (setup?.persona?.trim() || setup?.useSavedLogin) {
    ctx.notes.add("signin");
    lines.push(`// Witness runs this signed in as "${setup?.persona?.trim() || "the saved login"}". Point storageState at that session.`);
  }
  if (setup?.viewport?.trim()) {
    lines.push(`// Witness runs this at the "${setup.viewport.trim()}" viewport.`);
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

export function playwrightSpec(input: PlaywrightExportInput): string {
  const ctx: Ctx = { helpers: new Set(), secrets: new Map(), files: new Set(), notes: new Set(), responses: false };
  // Playwright refuses two tests with the same title in one file.
  const used = new Map<string, number>();
  const blocks = input.cases.map((entry) => {
    const count = (used.get(entry.title) ?? 0) + 1;
    used.set(entry.title, count);
    const title = count === 1 ? entry.title : `${entry.title} (${count})`;
    return caseBlock({ ...entry, title }, ctx).join("\n");
  });
  const header = [`// Exported from Witness: ${input.product}`, `// Run: npx playwright test <this file>   (set BASE_URL to test another environment)`];
  if (ctx.secrets.size > 0) {
    header.push(`// Secrets are read from the environment: ${[...ctx.secrets.keys()].join(", ")}`);
  }
  if (ctx.files.size > 0) {
    header.push(`// Uploads expect these in ./files: ${[...ctx.files].join(", ")}`);
  }
  const imports = ["test", "expect", ...(ctx.helpers.size > 0 ? ["type Locator", "type Page"] : [])];
  const helpers = Object.keys(HELPERS)
    .filter((name) => ctx.helpers.has(name))
    .map((name) => HELPERS[name]!);
  const parts = [
    header.join("\n"),
    `import { ${imports.join(", ")} } from "@playwright/test";`,
    `test.use({ baseURL: process.env.BASE_URL ?? ${str(input.baseUrl ?? "http://localhost:3000")} });`,
    ...blocks,
    ...helpers,
  ];
  return `${parts.join("\n\n")}\n`;
}

export function playwrightFileName(title: string) {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return `${slug || "witness"}.spec.ts`;
}
