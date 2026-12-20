// Target matching and step timing, against small local pages that reproduce real failures.
// Run with `pnpm --filter worker test` (needs Playwright's Chromium: `pnpm --filter worker exec playwright install chromium`).
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import type { CaseSpecActionStep } from "@witnessai/schema";
import { noteUsedElement, resolveLocator } from "./locators.js";
import { executeExpect } from "./run-checks.js";
import type { TargetConfig } from "./run-config.js";
import { executeStep } from "./run-steps.js";
import { HIGHLIGHTED_OPTION } from "./page-scripts.js";
import { answerDialogs } from "./run-view.js";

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

// A dropdown you type into that lists matches only after typing (like a server-side search), with
// the highlighted option given by aria-activedescendant.
const COMBO = `<!doctype html><body><main>
<label for="company">Company</label>
<input id="company" role="combobox" aria-expanded="false" aria-controls="list" autocomplete="off">
<ul id="list" role="listbox"></ul><p id="out">nothing</p>
<script>
const all = ["Acme Ltd", "Farmkart Foods", "Farmhouse Co"];
const input = document.getElementById("company"), list = document.getElementById("list");
let shown = [], active = -1;
function draw() {
  list.innerHTML = shown.map((n, i) => '<li role="option" id="o' + i + '"' + (i === active ? ' class="highlighted" aria-selected="true"' : '') + '>' + n + '</li>').join("");
  input.setAttribute("aria-activedescendant", active >= 0 ? "o" + active : "");
  list.querySelectorAll("li").forEach((li, i) => li.onclick = () => pick(i));
}
function pick(i) { input.value = shown[i]; document.getElementById("out").textContent = "picked " + shown[i]; shown = []; draw(); }
input.addEventListener("input", () => setTimeout(() => { shown = input.value ? all.filter((n) => n.toLowerCase().includes(input.value.toLowerCase())) : []; active = -1; draw(); }, 200));
input.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { active = Math.min(active + 1, shown.length - 1); draw(); }
  if (e.key === "Enter" && active >= 0) pick(active);
});
</script></main></body>`;

// A menu that opens only while the pointer rests on it; its label is a link to another page.
const MENU = `<!doctype html><style>
.menu ul { display: none; position: absolute; margin: 0; padding: 4px; background: #fff; }
.menu:hover ul { display: block; }
</style><body><nav><div class="menu"><a href="/products">Products</a>
<ul><li><a href="#" onclick="document.getElementById('out').textContent='pricing';return false">Pricing</a></li></ul></div></nav>
<main style="margin-top:80px"><p id="out">nothing</p></main></body>`;

// A sign-up form inside an iframe, as embedded forms and payment fields come; the second frame
// loads a moment after the page.
// A list whose Delete asks "Delete Witness delete me?" in a browser confirm box, and a date
// shown readably, for checks whose text starts with a dot.
const CONFIRM = `<!doctype html><body><main><ul id="deals"><li>Witness delete me</li><li>Witness test deal</li></ul>
<p>Expected close Dec 27, 2026</p>
<button onclick="if (confirm('Delete Witness delete me?')) document.querySelector('#deals li').remove()">Delete selected</button>
</main></body>`;
const FRAMED_FORM = `<!doctype html><body><main><label>Email <input id="em"></label>
<button onclick="parent.document.getElementById('out').textContent='joined ' + document.getElementById('em').value">Join</button></main></body>`;
const FRAMED = `<!doctype html><body><h1>Newsletter</h1><iframe src="/framed-form" style="border:4px solid #ccc;width:400px;height:120px"></iframe>
<div id="late"></div><p id="out">nothing</p>
<script>setTimeout(() => { document.getElementById("late").innerHTML = '<iframe srcdoc="<button>Accept cookies</button>"></iframe>'; }, 600);</script></body>`;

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
    res.end(req.url === "/confirm" ? CONFIRM : req.url === "/framed" ? FRAMED : req.url === "/framed-form" ? FRAMED_FORM : req.url === "/menu" ? MENU : req.url === "/combo" ? COMBO : req.url?.startsWith("/contact") && !req.url.startsWith("/contacts") ? CONTACT : LIST);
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

describe("dropdowns you type into", () => {
  it("reads the option Enter would pick", async () => {
    const page = await freshPage("/combo");
    await page.fill("#company", "farm");
    await page.waitForSelector("[role=option]");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(HIGHLIGHTED_OPTION), "Farmhouse Co");
    await page.close();
  });

  it("chooses an option that appears only after typing", async () => {
    const page = await freshPage("/combo");
    await executeStep(page, step({ intent: "choose", target: "Company", value: "Farmkart Foods" }), target(), "/tmp");
    assert.equal(await page.textContent("#out"), "picked Farmkart Foods");
    await page.close();
  });
});

describe("hover menus", () => {
  it("opens a hover-only menu, then clicks inside it", async () => {
    const page = await freshPage("/menu");
    await assert.rejects(page.getByRole("link", { name: "Pricing" }).click({ timeout: 500 }));
    await executeStep(page, step({ intent: "hover", target: "Products" }), target(), "/tmp");
    await executeStep(page, step({ intent: "click", target: "Pricing" }), target(), "/tmp");
    assert.equal(await page.textContent("#out"), "pricing");
    assert.match(page.url(), /\/menu$/);
    await page.close();
  });
});

describe("iframes", () => {
  it("fills and clicks inside an iframe, and waits for one that loads late", async () => {
    const page = await freshPage("/framed");
    await executeStep(page, step({ intent: "set", target: "Email", value: "ada@example.com" }), target(), "/tmp");
    await executeStep(page, step({ intent: "click", target: "Join" }), target(), "/tmp");
    assert.equal(await page.textContent("#out"), "joined ada@example.com");
    const late = await resolveLocator(page, "Accept cookies", PREF, "click");
    assert.match(late.selector, /in a frame$/);
    await page.close();
  });
});

describe("confirm boxes and dotted text", () => {
  it("answers a confirm box OK, so Delete really deletes", async () => {
    const page = await freshPage("/confirm");
    answerDialogs(page);
    await executeStep(page, step({ intent: "click", target: "Delete selected" }), target(), "/tmp");
    await executeExpect(page, { kind: "element_count", target: "Witness delete me", count: 0 }, target(), []);
    await executeExpect(page, { kind: "visible_text", texts: ["Witness test deal"] }, target(), []);
    await page.close();
  });

  it("counts text that starts with a dot as text, not a CSS selector", async () => {
    const page = await freshPage("/confirm");
    await executeExpect(page, { kind: "element_count", target: ".000000Z", count: 0 }, target(), []);
    await executeExpect(page, { kind: "element_count", target: "T00:00:00", count: 0 }, target(), []);
    await page.close();
  });
});
