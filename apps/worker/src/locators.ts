import type { Locator, Page } from "playwright";

export const DEFAULT_SELECTOR_PREFERENCE = [
  "data-testid",
  "data-test",
  "data-help",
  "aria",
  "text",
];

export type LocateMode = "click" | "fill" | "any";

export type ResolvedLocator = {
  locator: Locator;
  selector: string;
  candidates: string[];
};

type Attempt = { name: string; locator: Locator };

export async function resolveLocator(
  page: Page,
  target: string,
  preference: string[],
  mode: LocateMode = "any",
): Promise<ResolvedLocator> {
  const label = target.trim();
  if (!label) {
    throw new Error("Step is missing a target");
  }

  const attempts = buildAttempts(page, label, preference, mode);
  const candidates = attempts.map((attempt) => attempt.name);

  for (const attempt of attempts) {
    const locator = attempt.locator.first();
    if (await locator.isVisible().catch(() => false)) {
      return { locator, selector: attempt.name, candidates };
    }
  }

  const [first, ...rest] = attempts;
  if (!first) {
    throw new Error(`Could not find "${label}"`);
  }

  const combined = rest.reduce(
    (current, attempt) => current.or(attempt.locator),
    first.locator,
  );

  try {
    await combined.first().waitFor({ state: "visible", timeout: 8_000 });
  } catch {
    throw new Error(`Could not find "${label}". Tried ${candidates.join(", ")}`);
  }

  for (const attempt of attempts) {
    const locator = attempt.locator.first();
    if (await locator.isVisible().catch(() => false)) {
      return { locator, selector: attempt.name, candidates };
    }
  }

  return {
    locator: combined.first(),
    selector: candidates[0] ?? label,
    candidates,
  };
}

function buildAttempts(
  page: Page,
  target: string,
  preference: string[],
  mode: LocateMode,
): Attempt[] {
  const order = preference.length > 0 ? preference : DEFAULT_SELECTOR_PREFERENCE;
  const attempts: Attempt[] = [];

  if (looksLikeSelector(target)) {
    attempts.push({ name: target, locator: page.locator(target) });
  }

  for (const key of order) {
    switch (key) {
      case "data-testid":
        attempts.push({
          name: `[data-testid="${target}"]`,
          locator: page.getByTestId(target),
        });
        break;
      case "data-test":
        attempts.push({
          name: `[data-test="${escapeAttr(target)}"]`,
          locator: page.locator(`[data-test="${escapeAttr(target)}"]`),
        });
        break;
      case "data-help":
        attempts.push({
          name: `[data-help="${escapeAttr(target)}"]`,
          locator: page.locator(`[data-help="${escapeAttr(target)}"]`),
        });
        break;
      case "aria":
        attempts.push({
          name: `getByLabel(${target})`,
          locator: page.getByLabel(target, { exact: false }),
        });
        if (mode === "fill" || mode === "any") {
          attempts.push({
            name: `getByPlaceholder(${target})`,
            locator: page.getByPlaceholder(target, { exact: false }),
          });
          attempts.push({
            name: `getByRole(textbox, ${target})`,
            locator: page.getByRole("textbox", { name: target }),
          });
          attempts.push({
            name: `[name="${escapeAttr(target)}"]`,
            locator: page.locator(`[name="${escapeAttr(target)}"]`),
          });
          attempts.push({
            name: `getByRole(combobox, ${target})`,
            locator: page.getByRole("combobox", { name: target }),
          });
        }
        if (mode === "click" || mode === "any") {
          attempts.push({
            name: `getByRole(button, ${target})`,
            locator: page.getByRole("button", { name: target }),
          });
          attempts.push({
            name: `getByRole(link, ${target})`,
            locator: page.getByRole("link", { name: target }),
          });
          attempts.push({
            name: `getByRole(menuitem, ${target})`,
            locator: page.getByRole("menuitem", { name: target }),
          });
        }
        break;
      case "text":
        attempts.push({
          name: `getByText(${target})`,
          locator: page.getByText(target, { exact: false }),
        });
        break;
      default:
        break;
    }
  }

  return attempts;
}

function looksLikeSelector(target: string) {
  return /^[#.\[*]/.test(target) || target.includes(">>") || /^\/\//.test(target);
}

function escapeAttr(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}
