import { describe, expect, it } from "vitest";
import { caseSpecSchema } from "./case-spec";
import { playwrightFileName, playwrightSpec } from "./playwright-export";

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
  const out = playwrightSpec({ product: "Acme", baseUrl: "https://staging.acme.test", cases: [{ title: spec.title, spec }] });

  it("writes runnable steps with Witness-style locators", () => {
    expect(out).toContain('import { test, expect, type Locator, type Page } from "@playwright/test";');
    expect(out).toContain('const BASE_URL = process.env.BASE_URL ?? "https://staging.acme.test";\n\ntest.use({ baseURL: BASE_URL });');
    expect(out).toContain('await page.goto("/");');
    expect(out).toContain('await field(page, "Full name").first().fill("Ada \\"Countess\\" Lovelace");');
    expect(out).toContain('await choose(page, field(page, "Team size").first(), "11-50");');
    expect(out).toContain('if ((await page.getByText("Cookie banner").first().isVisible())) {\n    await page.getByRole("button", { name: "Accept" }).first().click();\n  }');
    expect(out).toContain('if (!(urlMatches(page.url(), "/done", "contains"))) {\n    await find(page, "Request demo").first().click();');
    expect(out).toContain("await page.waitForTimeout(500);");
    expect(out).toContain('await upload(page, "Attach invoice", "files/invoice.pdf");');
    expect(out).toContain("// Uploads expect these in ./files: invoice.pdf");
    expect(out).toContain('await expect(find(page, "Thanks").first()).toBeVisible();');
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

  it("names files from titles", () => {
    expect(playwrightFileName("Book a demo!")).toBe("book-a-demo.spec.ts");
    expect(playwrightFileName("***")).toBe("witness.spec.ts");
  });
});
