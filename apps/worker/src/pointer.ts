import type { Locator, Page } from "playwright";

const MAX_MOVE_STEPS = 12;
const MIN_MOVE_STEPS = 5;
const SKIP_MOVE_PX = 6;

const lastByPage = new WeakMap<Page, { x: number; y: number }>();

const POINTER_SCRIPT = `(() => {
  if (window.__witnessPointer) {
    return;
  }
  window.__witnessPointer = true;

  const ID = "witness-pointer";

  function ensure() {
    let el = document.getElementById(ID);
    if (el) {
      return el;
    }
    el = document.createElement("div");
    el.id = ID;
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M3 2.2L3.2 16.2L7.1 12.4L10.4 18.8L13.2 17.4L9.9 11.1L15.8 10.9L3 2.2Z" fill="#fff" stroke="#111" stroke-width="1.2" stroke-linejoin="round"/></svg>';
    Object.assign(el.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "20px",
      height: "20px",
      margin: "0",
      padding: "0",
      pointerEvents: "none",
      zIndex: "2147483647",
      transform: "translate(-20px, -20px)",
      transformOrigin: "2px 2px",
      transition: "none",
    });
    document.documentElement.appendChild(el);
    return el;
  }

  function onMove(event) {
    const el = ensure();
    el.style.transform = "translate(" + event.clientX + "px, " + event.clientY + "px) scale(1)";
  }

  function onDown() {
    ensure().style.filter = "drop-shadow(0 0 2px #facc15)";
  }

  function onUp() {
    ensure().style.filter = "none";
  }

  document.addEventListener("mousemove", onMove, { capture: true, passive: true });
  document.addEventListener("mousedown", onDown, { capture: true, passive: true });
  document.addEventListener("mouseup", onUp, { capture: true, passive: true });
  ensure();
})();`;

export async function installPointer(page: Page) {
  await page.addInitScript({ content: POINTER_SCRIPT });
  await page.evaluate(POINTER_SCRIPT).catch(() => undefined);
}

export async function clickLocator(page: Page, locator: Locator, showCursor: boolean) {
  if (showCursor) {
    await movePointerTo(page, locator);
  }
  await locator.click();
}

export async function fillLocator(
  page: Page,
  locator: Locator,
  value: string,
  showCursor: boolean,
) {
  if (showCursor) {
    await movePointerTo(page, locator);
  }
  await locator.fill(value);
}

export async function movePointerTo(page: Page, locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) {
    return;
  }
  const x = box.x + Math.min(Math.max(box.width / 2, 4), 24);
  const y = box.y + Math.min(Math.max(box.height / 2, 4), 16);
  const last = lastByPage.get(page) ?? { x: 8, y: 8 };
  const dist = Math.hypot(x - last.x, y - last.y);
  lastByPage.set(page, { x, y });
  if (dist < SKIP_MOVE_PX) {
    return;
  }
  const steps = Math.min(MAX_MOVE_STEPS, Math.max(MIN_MOVE_STEPS, Math.round(dist / 50)));
  await page.mouse.move(x, y, { steps });
}
