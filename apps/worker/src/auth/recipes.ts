import { prisma } from "@witnessai/db";
import {
  parseLoginCatalog,
  personaSlug,
  signInOriginFor,
  type LoginRecipe,
} from "@witnessai/schema";
import { sealLoginRecipe } from "@witnessai/schema/at-rest";
import type { BrowserContext, BrowserContextOptions, Page } from "playwright";
import { resolveLocator } from "../locators.js";
import { clickLocator, fillLocator } from "../pointer.js";
import { downloadJson, uploadJson } from "../s3.js";
import { resolveTargetUrl } from "../urls.js";

export type { LoginRecipe };

const USERNAME_LABELS = [
  "Email",
  "Username",
  "User name",
  "Email address",
  "E-mail",
  "User ID",
  "Userid",
  "Login",
  "email",
  "username",
  "user",
];
const PASSWORD_LABELS = ["Password", "password", "Passcode", "Current password"];
const SUBMIT_LABELS = [
  "Sign in",
  "Sign In",
  "Signin",
  "Sign-In",
  "Log in",
  "Log In",
  "Login",
  "Log-in",
  "Submit",
  "Continue",
  "Next",
];

export async function loadStorageState(
  recipe: LoginRecipe | null,
): Promise<BrowserContextOptions["storageState"]> {
  const key = storageStateKeyOf(recipe);
  if (!key) {
    return undefined;
  }
  try {
    return await downloadJson<Exclude<BrowserContextOptions["storageState"], string | undefined>>(key);
  } catch {
    return undefined;
  }
}

export async function applyLoginRecipe(
  page: Page,
  context: BrowserContext,
  recipe: LoginRecipe,
  target: { id: string; baseUrl: string; selectorPreference: string[]; showCursor?: boolean },
  personaName: string,
): Promise<void> {
  if (recipe.kind === "cookie" || recipe.kind === "magicUrl") {
    throw new Error(`Login recipe kind "${recipe.kind}" is not implemented`);
  }
  if (recipe.kind !== "credentials") {
    throw new Error("Credentials are required to sign in to this product");
  }

  await loginWithCredentials(page, recipe, target);
  await persistStorageState(context, recipe, target.id, personaName);
}

export async function persistStorageState(
  context: BrowserContext,
  recipe: LoginRecipe,
  targetId: string,
  personaName: string,
): Promise<string> {
  const key = `targets/${targetId}/storage-state/${personaSlug(personaName)}.json`;
  const state = await context.storageState();
  await uploadJson(key, state);

  const nextRecipe: LoginRecipe =
    recipe.kind === "credentials"
      ? { ...recipe, storageStateKey: key }
      : { kind: "storageState", storageStateKey: key };

  const current = await prisma.target.findUnique({ where: { id: targetId } });
  const catalog = parseLoginCatalog(current?.loginRecipe);
  const wanted = personaName.trim().toLowerCase();
  let found = false;
  const personas = catalog.personas.map((entry) => {
    if (entry.name.toLowerCase() !== wanted) {
      return entry;
    }
    found = true;
    if (entry.recipe.kind === "credentials" || entry.recipe.kind === "storageState") {
      return { name: entry.name, recipe: { ...entry.recipe, storageStateKey: key } };
    }
    return { name: entry.name, recipe: nextRecipe };
  });
  if (!found) {
    personas.push({ name: personaName, recipe: sealLoginRecipe(nextRecipe) });
  }

  await prisma.target.update({
    where: { id: targetId },
    data: { loginRecipe: { personas } },
  });

  return key;
}

/**
 * When a saved session has expired and the page is a sign-in page, the base URL to sign in on:
 * the product's, or a tenant subdomain the app sent us to. Null when the session looks fine.
 */
export async function staleSessionSignInBase(
  page: Page,
  recipe: LoginRecipe,
  baseUrl: string,
): Promise<string | null> {
  if (recipe.kind === "credentials" && recipe.successSelector) {
    const visible = await page
      .locator(recipe.successSelector)
      .first()
      .isVisible()
      .catch(() => false);
    if (visible) {
      return null;
    }
  }

  const loginUrl = loginUrlOf(recipe, baseUrl);
  if (!loginUrl) {
    return null;
  }
  return signInOriginFor(page.url(), loginUrl);
}

export function recipeFromUnknown(value: unknown): LoginRecipe | null {
  return parseLoginCatalog(value).personas[0]?.recipe ?? null;
}

function storageStateKeyOf(recipe: LoginRecipe | null): string | undefined {
  if (!recipe) {
    return undefined;
  }
  if (recipe.kind === "credentials" || recipe.kind === "storageState") {
    return recipe.storageStateKey;
  }
  return undefined;
}

function loginUrlOf(recipe: LoginRecipe, baseUrl: string): string | null {
  if (recipe.kind !== "credentials") {
    return null;
  }
  return resolveTargetUrl(baseUrl, recipe.loginUrl);
}

async function loginWithCredentials(
  page: Page,
  recipe: Extract<LoginRecipe, { kind: "credentials" }>,
  target: { baseUrl: string; selectorPreference: string[]; showCursor?: boolean },
) {
  const showCursor = Boolean(target.showCursor);
  const loginUrl = resolveTargetUrl(target.baseUrl, recipe.loginUrl);
  await page.goto(loginUrl, { waitUntil: "load" });
  await fillFirstMatch(
    page,
    recipe.usernameSelector ? [recipe.usernameSelector] : USERNAME_LABELS,
    recipe.username,
    target.selectorPreference,
    showCursor,
    "textbox",
  );
  await fillFirstMatch(
    page,
    recipe.passwordSelector ? [recipe.passwordSelector] : PASSWORD_LABELS,
    recipe.password,
    target.selectorPreference,
    showCursor,
    "textbox",
  );
  await submitLogin(page, target.selectorPreference, showCursor, recipe.submitSelector);

  if (recipe.successSelector) {
    await page.locator(recipe.successSelector).first().waitFor({ state: "visible", timeout: 15_000 });
    return;
  }

  await page.waitForURL((url) => {
    try {
      const current = new URL(url);
      const login = new URL(loginUrl);
      return current.pathname !== login.pathname;
    } catch {
      return url.toString() !== loginUrl;
    }
  }, { timeout: 15_000 });
}

async function fillFirstMatch(
  page: Page,
  labels: string[],
  value: string,
  preference: string[],
  showCursor: boolean,
  kind: "textbox" | "any" = "textbox",
) {
  const errors: string[] = [];
  for (const label of labels) {
    try {
      const found = await resolveLocator(page, label, preference, "fill", kind);
      await fillLocator(page, found.locator, value, showCursor);
      return;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(`Could not find a login field (${labels.join(", ")})`);
}

async function submitLogin(
  page: Page,
  preference: string[],
  showCursor: boolean,
  submitSelector?: string,
) {
  const labels = submitSelector?.trim() ? [submitSelector.trim()] : SUBMIT_LABELS;
  for (const label of labels) {
    try {
      const found = await resolveLocator(page, label, preference, "click", "button");
      await clickLocator(page, found.locator, showCursor);
      return;
    } catch {
      /* try the next label */
    }
  }

  // The named button may be worded differently on a tenant's own sign-in page; the form's
  // submit button signs in either way.
  const submit = page.locator('button[type="submit"], input[type="submit"]').first();
  if (await submit.isVisible().catch(() => false)) {
    await clickLocator(page, submit, showCursor);
    return;
  }

  if (submitSelector?.trim()) {
    throw new Error(`Could not find the sign-in button (${submitSelector})`);
  }

  await page.keyboard.press("Enter");
}
