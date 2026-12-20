import { describe, expect, it } from "vitest";
import { caseSpecSchema } from "./case-spec";
import { playwrightFileName, playwrightSpec } from "./playwright-export";
import { guideSentence } from "./guide";

const spec = caseSpecSchema.parse({
  version: "1",
  title: "Book a demo",
  setup: { persona: "ada", fixtures: [{ kind: "record", label: "a team exists" }] },
  steps: [
    { id: "s1", intent: "navigate", route: "/" },
    { id: "s2", intent: "set", target: "Full name", value: "Ada \"Countess\" Lovelace" },
    { id: "s3", intent: "set", target: "Password", value: "enc.v1.sealed", secret: true },
    { id: "s4", intent: "choose", target: "Team size", value: "11-50" },
    {
      id: "b1",
      intent: "branch",
      check: { kind: "visible_text", texts: ["Cookie banner"] },
      then: [{ id: "s5", intent: "click", target: "Accept", as: "button" }],
      else: [],
    },
    { id: "s6", intent: "click", target: "Request demo", unless: { kind: "url", value: "/done" } },
    { id: "s7", intent: "wait", value: "500" },
    { id: "s7b", intent: "set", target: "Attach invoice", value: "invoice.pdf", as: "file" },
    { id: "s8", intent: "assert", target: "Thanks" },
  ],
  expects: [{ kind: "element_count", target: "Delete", as: "button", count: 0 }, { kind: "no_js_errors" }, { kind: "http_status", url: "/api/demo", status: 201, method: "post" }],
});

describe("playwright export", () => {
  it("hovers before clicking into a hover menu", () => {
    const menu = caseSpecSchema.parse({
      version: "1",
      title: "Menu",
      setup: { persona: "anonymous visitor", fixtures: [] },
      steps: [
        { id: "s1", intent: "hover", target: "Products" },
        { id: "s2", intent: "click", target: "Pricing" },
      ],
      expects: [],
    });
    const out = playwrightSpec({ product: "Acme", baseUrl: "https://acme.test", cases: [{ title: "Menu", spec: menu }] });
    expect(out).toMatch(/"Products".*\)\)\.hover\(\);/);
    expect(guideSentence(menu.steps[0]!)).toBe("Point to **Products**.");
  });

  const out = playwrightSpec({ product: "Acme", baseUrl: "https://staging.acme.test", cases: [{ title: spec.title, spec }] });

  it("writes runnable steps with Witness-style locators", () => {
    expect(out).toContain('import { test, expect, type ElementHandle, type Frame, type Locator, type Page } from "@playwright/test";');
    expect(out).toContain('const BASE_URL = process.env.BASE_URL ?? "https://staging.acme.test";\n\ntest.use({ baseURL: BASE_URL, viewport: { width: 1440, height: 900 } });');
    expect(out).toContain('await page.goto("/");');
    expect(out).toContain('await (await pick(page, (exact, page) => field(page, "Full name", exact))).fill("Ada \\"Countess\\" Lovelace");');
    expect(out).toContain('await choose(page, (await pick(page, (exact, page) => field(page, "Team size", exact))), "11-50");');
    expect(out).toContain('if ((await seen(page, "Cookie banner").isVisible())) {\n    await click(page, (await pick(page, (exact, page) => page.getByRole("button", { name: "Accept", exact }))));\n  }');
    expect(out).toContain('if (!(urlMatches(page.url(), "/done", "contains"))) {\n    await click(page, (await pick(page, (exact, page) => find(page, "Request demo", exact))));');
    expect(out).toContain("await page.waitForTimeout(500);");
    expect(out).toContain('await upload(page, "Attach invoice", "files/invoice.pdf");');
    expect(out).toContain("// Uploads expect these in ./files: invoice.pdf");
    expect(out).toContain('await expect((await pick(page, (exact, page) => find(page, "Thanks", exact)))).toBeVisible();');
  });

  it("keeps secrets out of the file and notes what the run assumes", () => {
    expect(out).not.toContain("enc.v1.sealed");
    expect(out).toContain('.fill(process.env.WITNESS_PASSWORD ?? "");');
    expect(out).toContain("// Secrets are read from the environment: WITNESS_PASSWORD");
    expect(out).toContain('signs in as "ada" for this case, but the product has no saved login by that name');
    expect(out).toContain("// Assumes: a team exists");
  });

  it("checks errors and responses after the steps, with only the helpers it uses", () => {
    expect(out).toContain('page.on("pageerror"');
    expect(out).toContain('expect(errors, "JavaScript errors on the page").toEqual([]);');
    expect(out).toContain('await expect.poll(() => lastStatus(responses, "/api/demo", "post")).toBe(201);');
    expect(out).toContain(
      `await expect(page.locator(${JSON.stringify('button, [role="button"], input[type="submit"], input[type="button"]')}).filter({ hasText: "Delete", visible: true })).toHaveCount(0);`,
    );
    expect(out).toContain("function choose(");
    expect(out).not.toContain("function submit(");
    expect(out).not.toContain("function shows(");
  });

  it("keeps test titles unique", () => {
    const twice = playwrightSpec({ product: "Acme", baseUrl: null, cases: [{ title: "A", spec }, { title: "A", spec }] });
    expect(twice).toContain('test("A", async');
    expect(twice).toContain('test("A (2)", async');
  });

  it("signs in with the case's saved login from env, never writing credentials", () => {
    const logins = {
      personas: [
        { name: "Ada", recipe: { kind: "credentials" as const, loginUrl: "/login", username: "ada@acme.test", password: "enc.v1.pw", submitSelector: "Log in" } },
        { name: "ops", recipe: { kind: "storageState" as const, storageStateKey: "targets/t/storage-state/ops.json" } },
      ],
    };
    const anon = caseSpecSchema.parse({ version: "1", title: "Pricing", steps: [{ id: "s1", intent: "navigate", route: "/pricing" }] });
    const ops = caseSpecSchema.parse({ ...anon, setup: { persona: "ops" } });
    const file = playwrightSpec({ product: "Acme", baseUrl: null, logins, cases: [{ title: "Book", spec }, { title: "Pricing", spec: anon }, { title: "Ops", spec: ops }] });
    expect(file).not.toContain("ada@acme.test");
    expect(file).not.toContain("enc.v1");
    expect(file).toContain('const LOGIN_ADA: Login = {\n  loginUrl: "/login",\n  username: process.env.WITNESS_ADA_USERNAME ?? "",\n  password: process.env.WITNESS_ADA_PASSWORD ?? "",\n  submitSelector: "Log in",\n};');
    expect(file).toContain('test.describe("Signed in as Ada", () => {\n  test.use({ storageState: async ({ browser }, use) => use(await session(browser, LOGIN_ADA)) });');
    expect(file).toContain('test.describe("Signed in as ops", () => {\n  test.use({ storageState: process.env.WITNESS_OPS_STORAGE_STATE });');
    expect(file).toMatch(/^test\("Pricing"/m);
    expect(file).toContain("WITNESS_ADA_USERNAME, WITNESS_ADA_PASSWORD, WITNESS_OPS_STORAGE_STATE");
    expect(file).toContain("type Browser, type BrowserContext");
  });

  it("runs each case at its viewport, grouped with its login", () => {
    const viewports = {
      active: "laptop",
      items: [
        { slug: "laptop", name: "Laptop", group: "desktop", width: 1280, height: 720 },
        { slug: "iphone-13", name: "iPhone 13", group: "phone", width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 3, playwrightDevice: "iPhone 13" },
        { slug: "fold", name: "Fold", group: "fold", width: 374, height: 832, isMobile: true, userAgent: "UA" },
      ],
    };
    const base = { version: "1", title: "X", steps: [{ id: "s1", intent: "navigate", route: "/" }] };
    const at = (viewport?: string) => caseSpecSchema.parse({ ...base, setup: viewport ? { viewport } : {} });
    const file = playwrightSpec({
      product: "Acme",
      baseUrl: null,
      viewports,
      cases: [
        { title: "Default", spec: at() },
        { title: "Laptop named", spec: at("laptop") },
        { title: "Phone", spec: at("iphone-13") },
        { title: "Fold", spec: at("Fold") },
        { title: "Gone", spec: at("watch") },
      ],
    });
    expect(file).toContain("test.use({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });");
    expect(file).toContain('import { test, expect, devices } from "@playwright/test";');
    expect(file).toContain('const { defaultBrowserType: _iphone_13, ...IPHONE_13 } = devices["iPhone 13"];');
    expect(file).toContain('test.describe("On iPhone 13", () => {\n  test.use(IPHONE_13);');
    expect(file).toContain('test.use({ viewport: { width: 374, height: 832 }, isMobile: true, userAgent: "UA" });');
    expect(file).toMatch(/^test\("Laptop named"/m);
    expect(file).toContain('the "watch" viewport, which the product no longer has');
  });

  it("names files from titles", () => {
    expect(playwrightFileName("Book a demo!")).toBe("book-a-demo.spec.ts");
    expect(playwrightFileName("***")).toBe("witness.spec.ts");
  });
});

describe("selectors and confirm boxes", () => {
  it("counts text that starts with a dot as text, not a selector", async () => {
    const { looksLikeCssSelector } = await import("./target-kind");
    expect(looksLikeCssSelector(".000000Z")).toBe(false);
    expect(looksLikeCssSelector("T00:00:00")).toBe(false);
    expect(looksLikeCssSelector(".toast")).toBe(true);
    expect(looksLikeCssSelector("#main")).toBe(true);
    expect(looksLikeCssSelector("[data-x]")).toBe(true);
    expect(looksLikeCssSelector("a >> b")).toBe(true);
  });

  it("answers confirm boxes OK and counts dotted text as text", () => {
    const dated = caseSpecSchema.parse({
      version: "1",
      title: "Dates",
      setup: { persona: "anonymous visitor", fixtures: [] },
      steps: [{ id: "s1", intent: "navigate", route: "/" }],
      expects: [{ kind: "element_count", target: ".000000Z", count: 0 }],
    });
    const out = playwrightSpec({ product: "Acme", baseUrl: "https://acme.test", cases: [{ title: "Dates", spec: dated }] });
    expect(out).toContain('page.on("dialog", (dialog) => void dialog.accept())');
    expect(out).not.toContain('page.locator(".000000Z")');
  });
});
