import { z } from "zod";

export const loginRecipeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("credentials"),
    loginUrl: z.string().min(1, "Login URL is required"),
    username: z.string().min(1, "Username is required"),
    password: z.string().min(1, "Password is required"),
    usernameSelector: z.string().optional(),
    passwordSelector: z.string().optional(),
    submitSelector: z.string().optional(),
    successSelector: z.string().optional(),
    storageStateKey: z.string().optional(),
  }),
  z.object({
    kind: z.literal("storageState"),
    storageStateKey: z.string().min(1, "storageStateKey is required"),
  }),
  z.object({
    kind: z.literal("cookie"),
    cookies: z.array(
      z.object({
        name: z.string(),
        value: z.string(),
        domain: z.string(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("magicUrl"),
    url: z.string().min(1),
  }),
]);

export const loginRecipeWriteSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("credentials"),
    loginUrl: z.string().min(1, "Login URL is required"),
    username: z.string().min(1, "Username is required"),
    password: z.string().optional(),
    usernameSelector: z.string().optional(),
    passwordSelector: z.string().optional(),
    submitSelector: z.string().optional(),
    successSelector: z.string().optional(),
    storageStateKey: z.string().optional(),
  }),
  z.object({
    kind: z.literal("storageState"),
    storageStateKey: z.string().min(1, "storageStateKey is required"),
  }),
  z.object({
    kind: z.literal("cookie"),
    cookies: z.array(
      z.object({
        name: z.string(),
        value: z.string(),
        domain: z.string(),
      }),
    ),
  }),
  z.object({
    kind: z.literal("magicUrl"),
    url: z.string().min(1),
  }),
]);

export type LoginRecipe = z.infer<typeof loginRecipeSchema>;

export type RedactedLoginRecipe = {
  kind: LoginRecipe["kind"];
  loginUrl?: string;
  username?: string;
  hasPassword: boolean;
  usernameSelector?: string;
  passwordSelector?: string;
  submitSelector?: string;
  successSelector?: string;
  storageStateKey?: string;
  storageStateReady: boolean;
};

export function isEmptyLoginRecipe(value: unknown): boolean {
  return (
    value == null ||
    (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
  );
}

export function parseLoginRecipe(value: unknown): LoginRecipe | null {
  if (isEmptyLoginRecipe(value)) {
    return null;
  }
  return loginRecipeSchema.parse(value);
}

export function isAnonymousPersona(persona?: string | null): boolean {
  const value = persona?.trim().toLowerCase() ?? "";
  return value === "" || value === "anonymous" || value === "anonymous visitor";
}

export function shouldUseSavedLogin(setup?: {
  persona?: string | null;
  useSavedLogin?: boolean;
} | null): boolean {
  if (setup?.useSavedLogin === false) {
    return false;
  }
  if (setup?.useSavedLogin === true) {
    return true;
  }
  return !isAnonymousPersona(setup?.persona);
}

export function redactLoginRecipe(value: unknown): RedactedLoginRecipe | null {
  const recipe = parseLoginRecipe(value);
  if (!recipe) {
    return null;
  }
  if (recipe.kind === "credentials") {
    return {
      kind: recipe.kind,
      loginUrl: recipe.loginUrl,
      username: recipe.username,
      hasPassword: Boolean(recipe.password),
      usernameSelector: recipe.usernameSelector,
      passwordSelector: recipe.passwordSelector,
      submitSelector: recipe.submitSelector,
      successSelector: recipe.successSelector,
      storageStateKey: recipe.storageStateKey,
      storageStateReady: Boolean(recipe.storageStateKey),
    };
  }
  if (recipe.kind === "storageState") {
    return {
      kind: recipe.kind,
      hasPassword: false,
      storageStateKey: recipe.storageStateKey,
      storageStateReady: Boolean(recipe.storageStateKey),
    };
  }
  return {
    kind: recipe.kind,
    hasPassword: false,
    storageStateReady: false,
  };
}

export function mergeLoginRecipe(existing: unknown, incoming: unknown): LoginRecipe | Record<string, never> {
  if (isEmptyLoginRecipe(incoming)) {
    return {};
  }

  const parsed = loginRecipeWriteSchema.parse(incoming);
  if (parsed.kind !== "credentials") {
    return loginRecipeSchema.parse(parsed);
  }

  const previous = isEmptyLoginRecipe(existing) ? null : loginRecipeSchema.safeParse(existing);
  const previousCredentials =
    previous?.success && previous.data.kind === "credentials" ? previous.data : null;
  const password = parsed.password || previousCredentials?.password;
  if (!password) {
    throw new Error("Password is required");
  }

  const credentialsChanged =
    !previousCredentials ||
    previousCredentials.loginUrl !== parsed.loginUrl ||
    previousCredentials.username !== parsed.username ||
    Boolean(parsed.password && parsed.password !== previousCredentials.password);

  const usernameSelector = parsed.usernameSelector?.trim() || undefined;
  const passwordSelector = parsed.passwordSelector?.trim() || undefined;
  const submitSelector = parsed.submitSelector?.trim() || undefined;
  const successSelector = parsed.successSelector?.trim() || undefined;

  return {
    kind: "credentials",
    loginUrl: parsed.loginUrl,
    username: parsed.username,
    password,
    ...(usernameSelector ? { usernameSelector } : {}),
    ...(passwordSelector ? { passwordSelector } : {}),
    ...(submitSelector ? { submitSelector } : {}),
    ...(successSelector ? { successSelector } : {}),
    ...(!credentialsChanged && (parsed.storageStateKey || previousCredentials?.storageStateKey)
      ? { storageStateKey: parsed.storageStateKey ?? previousCredentials?.storageStateKey }
      : {}),
  };
}

export const loginCatalogSchema = z.object({
  personas: z.array(
    z.object({
      name: z.string().min(1),
      recipe: loginRecipeSchema,
    }),
  ),
});

export type LoginCatalog = z.infer<typeof loginCatalogSchema>;

export type RedactedLoginCatalog = {
  personas: Array<{ name: string; recipe: RedactedLoginRecipe }>;
};

export function personaSlug(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "default";
}

export function parseLoginCatalog(value: unknown): LoginCatalog {
  if (isEmptyLoginRecipe(value)) {
    return { personas: [] };
  }
  if (value && typeof value === "object" && Array.isArray((value as { personas?: unknown }).personas)) {
    return loginCatalogSchema.parse(value);
  }
  const single = loginRecipeSchema.safeParse(value);
  if (single.success) {
    return { personas: [{ name: "default", recipe: single.data }] };
  }
  return { personas: [] };
}

export function redactLoginCatalog(value: unknown): RedactedLoginCatalog | null {
  const catalog = parseLoginCatalog(value);
  if (catalog.personas.length === 0) {
    return null;
  }
  return {
    personas: catalog.personas.map((entry) => ({
      name: entry.name,
      recipe: redactLoginRecipe(entry.recipe) as RedactedLoginRecipe,
    })),
  };
}

export function catalogStorageKeys(value: unknown): string[] {
  return parseLoginCatalog(value)
    .personas
    .map((entry) =>
      entry.recipe.kind === "credentials" || entry.recipe.kind === "storageState"
        ? entry.recipe.storageStateKey
        : undefined,
    )
    .filter((key): key is string => Boolean(key));
}

export function mergeLoginCatalog(
  existing: unknown,
  incoming: unknown,
): LoginCatalog | Record<string, never> {
  if (isEmptyLoginRecipe(incoming)) {
    return {};
  }
  const previous = parseLoginCatalog(existing);
  if (incoming && typeof incoming === "object" && Array.isArray((incoming as { personas?: unknown }).personas)) {
    const rows = (incoming as { personas: Array<{ name?: unknown; recipe?: unknown }> }).personas;
    const personas = rows
      .map((row) => {
        const name = typeof row.name === "string" ? row.name.trim() : "";
        if (!name) {
          return null;
        }
        const prior = previous.personas.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
        const recipe = mergeLoginRecipe(prior?.recipe ?? {}, row.recipe ?? {});
        if (isEmptyLoginRecipe(recipe)) {
          return null;
        }
        return { name, recipe: recipe as LoginRecipe };
      })
      .filter((entry): entry is { name: string; recipe: LoginRecipe } => Boolean(entry));
    return personas.length > 0 ? { personas } : {};
  }
  const prior = previous.personas[0];
  const recipe = mergeLoginRecipe(prior?.recipe ?? {}, incoming);
  if (isEmptyLoginRecipe(recipe)) {
    return {};
  }
  return { personas: [{ name: prior?.name ?? "default", recipe: recipe as LoginRecipe }] };
}

export function resolveLoginPersona(
  catalog: LoginCatalog,
  setup?: { persona?: string | null; useSavedLogin?: boolean } | null,
): { name: string; recipe: LoginRecipe } | null {
  if (!shouldUseSavedLogin(setup)) {
    return null;
  }
  if (isAnonymousPersona(setup?.persona)) {
    if (setup?.useSavedLogin !== true) {
      return null;
    }
    const fallback =
      catalog.personas.find((entry) => entry.name.toLowerCase() === "default") ??
      (catalog.personas.length === 1 ? catalog.personas[0] : undefined);
    return fallback ?? null;
  }
  const wanted = setup?.persona?.trim().toLowerCase() ?? "";
  return catalog.personas.find((entry) => entry.name.toLowerCase() === wanted) ?? null;
}

/**
 * Whether the page is the product's sign-in page: the login URL's path, on its host or on a
 * subdomain of it (or a parent of it). Multi-tenant apps send a signed-out user to their own
 * tenant's sign-in page (acme.example.test/login for a login URL of example.test/login). Returns
 * the origin to sign in on, or null when the page isn't a sign-in page.
 */
export function signInOriginFor(currentUrl: string, loginUrl: string): string | null {
  let current: URL;
  let login: URL;
  try {
    current = new URL(currentUrl);
    login = new URL(loginUrl);
  } catch {
    return null;
  }
  const trim = (path: string) => path.replace(/\/+$/, "") || "/";
  if (trim(current.pathname) !== trim(login.pathname) || current.protocol !== login.protocol) {
    return null;
  }
  const a = current.hostname.toLowerCase();
  const b = login.hostname.toLowerCase();
  const related = a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
  return related ? current.origin : null;
}

/**
 * A multi-tenant app can answer example.test/crm/deals by sending you to your own tenant's home
 * (acme.example.test/dashboard), losing the page you asked for. Returns the page you asked for on
 * that tenant's host, to open once more, or null when there's nothing to retry.
 */
export function tenantRetryUrl(requestedUrl: string, finalUrl: string): string | null {
  let requested: URL;
  let final: URL;
  try {
    requested = new URL(requestedUrl);
    final = new URL(finalUrl);
  } catch {
    return null;
  }
  const host = requested.hostname.toLowerCase();
  const tenant = final.hostname.toLowerCase();
  if (tenant === host || !tenant.endsWith(`.${host}`) || final.protocol !== requested.protocol) {
    return null;
  }
  if (final.pathname === requested.pathname) {
    return null;
  }
  return `${final.origin}${requested.pathname}${requested.search}${requested.hash}`;
}
