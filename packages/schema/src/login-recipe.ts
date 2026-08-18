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
