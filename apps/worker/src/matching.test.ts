// Target matching and step timing, against small local pages that reproduce real failures.
// Run with `pnpm --filter worker test` (needs Playwright's Chromium: `pnpm --filter worker exec playwright install chromium`).
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import type { CaseSpecActionStep } from "@witnessai/schema";
import { noteUsedElement, resolveLocator } from "./locators.js";
import { executeExpect, executeStep, type TargetConfig } from "./spec-run.js";

const PREF = ["data-testid", "data-test", "data-help", "aria", "text"];

// A CRM-like page: a sidebar search box, a top-bar search icon, a dev-tool overlay with an "Edit"
// button outside <main>, and in <main> a filter form, a hidden copy of a name, and a link that
// navigates to the contact's page.
const LIST = `<!doctype html><body>
<nav><input aria-label="Search menu" placeholder="Search menu…"><a href="/contacts" aria-label="Contacts">Contacts</a></nav>
<header><button aria-label="Search" onclick="out('top bar')">S</button></header>
<main>
  <span hidden>Elizabeth Oriade</span>
  <form onsubmit="return false"><label>Contact <input id="contact"></label>
    <input placeholder="Search name, email…"><button onclick="out('form: ' + this.form.querySelector('[placeholder]').value)">Search</button>
  </form>
  <a href="/contact" onclick="setTimeout(() => location.href = '/contact', 150); return false">Elizabeth Oriade</a>
  <button onclick="setTimeout(() => history.pushState({}, '', '/contacts/create'), 300)">Add later</button>
  <label>Contact type <select><option>Company</option><option selected>Individual</option></select></label>
  <p id="out">nothing</p>
</main>
<div style="position:fixed;right:0;bottom:0"><button aria-label="Edit" onclick="out('overlay')">Edit with Tool</button></div>
<script>function out(t) { document.getElementById('out').textContent = t; }</script>
</body>`;
const CONTACT = `<!doctype html><body><main><h1>Elizabeth Oriade</h1>
<a href="#" onclick="document.getElementById('out').textContent='page edit';return false">Edit</a><p id="out">nothing</p></main>
<div style="position:fixed;right:0;bottom:0"><button aria-label="Edit" onclick="document.getElementById('out').textContent='overlay'">Edit with Tool</button></div></body>`;

let server: Server;
let browser: Browser;
let base: string;

const target = (): TargetConfig => ({
  baseUrl: base,
  viewportCatalog: null,
  viewport: { width: 1280, height: 800 },
  timezone: "UTC",
  selectorPreference: PREF,
  waitStrategy: "load",
  loginRecipe: null,
  showCursor: false,
  pace: { name: "fast", slowMoMs: 0, stepDwellMs: 0, settleMs: 0, smoothScroll: false, allowCursor: false },
});
const step = (s: Omit<CaseSpecActionStep, "id">) => ({ id: "s", ...s }) as CaseSpecActionStep;

async function freshPage(path = "/list"): Promise<Page> {
  const page = await browser.newPage();
  page.setDefaultTimeout(4_000);
  await page.goto(base + path);
  return page;
}

before(async () => {
  server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(req.url?.startsWith("/contact") && !req.url.startsWith("/contacts") ? CONTACT : LIST);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

describe("target matching", () => {
  it("fills the field labelled Contact, not a link labelled Contacts", async () => {
    const page = await freshPage();
    const found = await resolveLocator(page, "Contact", PREF, "fill");
    assert.equal(await found.locator.getAttribute("id"), "contact");
    await page.close();
  });

  it("prefers a whole-name match, in the main content, on a fresh page", async () => {
    const page = await freshPage();
    const found = await resolveLocator(page, "Search", PREF, "click");
    await found.locator.click();
    assert.match((await page.textContent("#out")) ?? "", /^form/);
    await page.close();
  });

  it("clicks the Search button nearest the field the last step filled", async () => {
    const page = await freshPage();
    const box = await resolveLocator(page, "Search name, email…", PREF, "fill");
    await box.locator.fill("blake");
    await noteUsedElement(box.locator);
    const found = await resolveLocator(page, "Search", PREF, "click");
    await found.locator.click();
    assert.equal(await page.textContent("#out"), "form: blake");
    await page.close();
  });

  it("skips a dev-tool overlay's Edit button for the page's own Edit", async () => {
    const page = await freshPage("/contact");
    const found = await resolveLocator(page, "Edit", PREF, "click");
    await found.locator.click();
    assert.equal(await page.textContent("#out"), "page edit");
    await page.close();
  });
});

describe("step timing", () => {
  it("waits for the page a click navigates to before the next step", async () => {
    const page = await freshPage();
    await executeStep(page, step({ intent: "click", target: "Elizabeth Oriade" }), target(), "/tmp");
    await executeStep(page, step({ intent: "click", target: "Edit" }), target(), "/tmp");
    assert.equal(page.url(), `${base}/contact`);
    assert.equal(await page.textContent("#out"), "page edit");
    await page.close();
  });

  it("lets a URL check wait for an in-app route change", async () => {
    const page = await freshPage();
    await executeStep(page, step({ intent: "click", target: "Add later" }), target(), "/tmp");
    await executeExpect(page, { kind: "url", match: "contains", value: "/contacts/create" }, target(), []);
    await page.close();
  });

  it("passes a text check when a hidden copy comes first", async () => {
    const page = await freshPage();
    await executeExpect(page, { kind: "visible_text", texts: ["Elizabeth Oriade"] }, target(), []);
    await page.close();
  });

  it("passes a text check on a dropdown's chosen option", async () => {
    const page = await freshPage();
    await executeExpect(page, { kind: "visible_text", texts: ["Individual"] }, target(), []);
    await assert.rejects(executeExpect(page, { kind: "visible_text", texts: ["Company"] }, target(), []));
    await page.close();
  });

  it("waits for the text after 'wait for'", async () => {
    const page = await freshPage();
    await executeStep(page, step({ intent: "wait", target: "for Elizabeth Oriade" }), target(), "/tmp");
    await page.close();
  });
});
