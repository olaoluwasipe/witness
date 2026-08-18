import type { Locator, Page } from "playwright";
import type { TargetKind } from "@witnessai/schema";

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
  kind: TargetKind = "any",
): Promise<ResolvedLocator> {
  const label = target.trim();
  if (!label) {
    throw new Error("Step is missing a target");
  }

  const attempts = buildAttempts(page, label, preference, mode, kind);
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

function effectiveKind(kind: TargetKind, mode: LocateMode): TargetKind {
  if (kind !== "any") {
    return kind;
  }
  return mode === "fill" ? "textbox" : "any";
}

function buildAttempts(
  page: Page,
  target: string,
  preference: string[],
  mode: LocateMode,
  kind: TargetKind,
): Attempt[] {
  const resolved = effectiveKind(kind, mode);
  const order = preference.length > 0 ? preference : DEFAULT_SELECTOR_PREFERENCE;
  const attempts: Attempt[] = [];

  if (looksLikeSelector(target)) {
    attempts.push({ name: target, locator: page.locator(target) });
  }

  if (resolved === "text") {
    attempts.push({
      name: `getByText(${target})`,
      locator: page.getByText(target, { exact: false }),
    });
    return attempts;
  }

  for (const key of order) {
    switch (key) {
      case "data-testid":
        attempts.push({
          name: `[data-testid="${target}"]`,
          locator: narrow(page, page.getByTestId(target), resolved),
        });
        break;
      case "data-test":
        attempts.push({
          name: `[data-test="${escapeAttr(target)}"]`,
          locator: narrow(page, page.locator(`[data-test="${escapeAttr(target)}"]`), resolved),
        });
        break;
      case "data-help":
        attempts.push({
          name: `[data-help="${escapeAttr(target)}"]`,
          locator: narrow(page, page.locator(`[data-help="${escapeAttr(target)}"]`), resolved),
        });
        break;
      case "aria":
        attempts.push(...ariaAttempts(page, target, resolved, mode));
        break;
      case "text":
        if (resolved === "any") {
          attempts.push({
            name: `getByText(${target})`,
            locator: page.getByText(target, { exact: false }),
          });
        }
        break;
      default:
        break;
    }
  }

  return attempts;
}

function ariaAttempts(page: Page, target: string, kind: TargetKind, mode: LocateMode): Attempt[] {
  switch (kind) {
    case "textbox":
      return [
        {
          name: `getByLabel(${target})`,
          locator: page.getByLabel(target, { exact: false }),
        },
        {
          name: `getByPlaceholder(${target})`,
          locator: page.getByPlaceholder(target, { exact: false }),
        },
        {
          name: `getByRole(textbox, ${target})`,
          locator: page.getByRole("textbox", { name: target, exact: false }),
        },
        {
          name: `getByRole(searchbox, ${target})`,
          locator: page.getByRole("searchbox", { name: target, exact: false }),
        },
        ...idAttempts(page, target),
      ];
    case "button":
      return [
        {
          name: `getByRole(button, ${target})`,
          locator: page.getByRole("button", { name: target, exact: false }),
        },
        {
          name: `getByRole(menuitem, ${target})`,
          locator: page.getByRole("menuitem", { name: target, exact: false }),
        },
        {
          name: `getByLabel(${target})`,
          locator: page.getByLabel(target, { exact: false }),
        },
        ...idAttempts(page, target),
      ];
    case "link":
      return [
        {
          name: `getByRole(link, ${target})`,
          locator: page.getByRole("link", { name: target, exact: false }),
        },
        ...idAttempts(page, target),
      ];
    case "checkbox":
      return [
        {
          name: `getByRole(checkbox, ${target})`,
          locator: page.getByRole("checkbox", { name: target, exact: false }),
        },
        {
          name: `getByLabel(${target})`,
          locator: page.getByLabel(target, { exact: false }),
        },
        ...idAttempts(page, target),
      ];
    case "select":
      return [
        {
          name: `getByLabel(${target})`,
          locator: page.getByLabel(target, { exact: false }),
        },
        {
          name: `getByRole(combobox, ${target})`,
          locator: page.getByRole("combobox", { name: target, exact: false }),
        },
        {
          name: `select[name="${escapeAttr(target)}"]`,
          locator: page.locator(`select[name="${escapeAttr(target)}" i]`),
        },
        ...idAttempts(page, target),
      ];
    default:
      return mixedAriaAttempts(page, target, mode);
  }
}

function mixedAriaAttempts(page: Page, target: string, mode: LocateMode): Attempt[] {
  const attempts: Attempt[] = [
    {
      name: `getByLabel(${target})`,
      locator: page.getByLabel(target, { exact: false }),
    },
    ...idAttempts(page, target),
  ];
  if (mode === "fill" || mode === "any") {
    attempts.push(
      {
        name: `getByPlaceholder(${target})`,
        locator: page.getByPlaceholder(target, { exact: false }),
      },
      {
        name: `getByRole(textbox, ${target})`,
        locator: page.getByRole("textbox", { name: target, exact: false }),
      },
      {
        name: `getByRole(combobox, ${target})`,
        locator: page.getByRole("combobox", { name: target, exact: false }),
      },
    );
  }
  if (mode === "click" || mode === "any") {
    attempts.push(
      {
        name: `getByRole(button, ${target})`,
        locator: page.getByRole("button", { name: target, exact: false }),
      },
      {
        name: `getByRole(link, ${target})`,
        locator: page.getByRole("link", { name: target, exact: false }),
      },
      {
        name: `getByRole(menuitem, ${target})`,
        locator: page.getByRole("menuitem", { name: target, exact: false }),
      },
    );
  }
  return attempts;
}

function idAttempts(page: Page, target: string): Attempt[] {
  const id = escapeAttr(target);
  const attempts: Attempt[] = [
    {
      name: `[id="${target}" i]`,
      locator: page.locator(`[id="${id}" i]`),
    },
    {
      name: `[name="${target}" i]`,
      locator: page.locator(`[name="${id}" i]`),
    },
  ];
  if (!/\s/.test(target) && /^[A-Za-z_][\w:-]*$/.test(target)) {
    attempts.unshift({
      name: `#${target}`,
      locator: page.locator(`#${target}`),
    });
  }
  return attempts;
}

function narrow(page: Page, locator: Locator, kind: TargetKind): Locator {
  switch (kind) {
    case "textbox":
      return locator.and(page.locator('input, textarea, [contenteditable="true"]'));
    case "button":
      return locator.and(page.locator('button, [role="button"], input[type="submit"], input[type="button"]'));
    case "link":
      return locator.and(page.locator("a, [role='link']"));
    case "checkbox":
      return locator.and(page.locator('input[type="checkbox"], [role="checkbox"]'));
    case "select":
      return locator.and(page.locator('select, [role="combobox"]'));
    default:
      return locator;
  }
}

function looksLikeSelector(target: string) {
  return /^[#.\[*]/.test(target) || target.includes(">>") || /^\/\//.test(target);
}

function escapeAttr(value: string) {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
}
