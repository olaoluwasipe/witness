import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import {
  casePromptSchema,
  type CasePrompt,
  type CasePromptStep,
} from "./case-prompt";
import { caseSpecSchema, type CaseSpec, type CaseSpecStep } from "./case-spec";
import {
  parseLoginCatalog,
  type LoginCatalog,
  type LoginRecipe,
} from "./login-recipe";

const PREFIX = "enc.v1.";
const MASK = "••••";

function keyBytes(): Buffer | null {
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (!raw) {
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  return createHash("sha256").update(raw).digest();
}

export function isSealedSecret(value: string) {
  return value.startsWith(PREFIX);
}

export function sealString(plain: string, aad = "secret"): string {
  if (!plain || isSealedSecret(plain)) {
    return plain;
  }
  const key = keyBytes();
  if (!key) {
    return plain;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64url")}.${tag.toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function openString(value: string, aad = "secret"): string {
  if (!isSealedSecret(value)) {
    return value;
  }
  const key = keyBytes();
  if (!key) {
    throw new Error("DATA_ENCRYPTION_KEY is required to read sealed secrets");
  }
  const [ivPart, tagPart, dataPart] = value.slice(PREFIX.length).split(".");
  if (!ivPart || !tagPart || !dataPart) {
    throw new Error("Corrupt sealed secret");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivPart, "base64url"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, "base64url")), decipher.final()]).toString("utf8");
}

export function sealLoginRecipe(recipe: LoginRecipe): LoginRecipe {
  if (recipe.kind === "credentials") {
    return { ...recipe, password: sealString(recipe.password, "password") };
  }
  if (recipe.kind === "cookie") {
    return {
      ...recipe,
      cookies: recipe.cookies.map((cookie) => ({
        ...cookie,
        value: sealString(cookie.value, "cookie"),
      })),
    };
  }
  if (recipe.kind === "magicUrl") {
    return { ...recipe, url: sealString(recipe.url, "magicUrl") };
  }
  return recipe;
}

export function openLoginRecipe(recipe: LoginRecipe): LoginRecipe {
  if (recipe.kind === "credentials") {
    return { ...recipe, password: openString(recipe.password, "password") };
  }
  if (recipe.kind === "cookie") {
    return {
      ...recipe,
      cookies: recipe.cookies.map((cookie) => ({
        ...cookie,
        value: openString(cookie.value, "cookie"),
      })),
    };
  }
  if (recipe.kind === "magicUrl") {
    return { ...recipe, url: openString(recipe.url, "magicUrl") };
  }
  return recipe;
}

export function sealLoginCatalog(value: unknown): LoginCatalog | Record<string, never> {
  const catalog = parseLoginCatalog(value);
  if (catalog.personas.length === 0) {
    return {};
  }
  return {
    personas: catalog.personas.map((entry) => ({
      name: entry.name,
      recipe: sealLoginRecipe(entry.recipe),
    })),
  };
}

export function openLoginCatalog(value: unknown): LoginCatalog {
  const catalog = parseLoginCatalog(value);
  return {
    personas: catalog.personas.map((entry) => ({
      name: entry.name,
      recipe: openLoginRecipe(entry.recipe),
    })),
  };
}

export function sealPromptSecrets(prompt: CasePrompt): CasePrompt {
  return { ...prompt, what: { ...prompt.what, steps: mapSteps(prompt.what.steps, sealActionValue) } };
}

export function sealSpecSecrets(spec: CaseSpec): CaseSpec {
  return { ...spec, steps: mapSteps(spec.steps, sealActionValue) };
}

export function revealPromptSecrets(value: unknown, reveal: boolean): unknown {
  const parsed = casePromptSchema.safeParse(value);
  if (!parsed.success) {
    return value;
  }
  return {
    ...parsed.data,
    what: {
      ...parsed.data.what,
      steps: mapSteps(parsed.data.what.steps, (step) => revealActionValue(step, reveal)),
    },
  };
}

export function revealSpecSecrets(value: unknown, reveal: boolean): unknown {
  const parsed = caseSpecSchema.safeParse(value);
  if (!parsed.success) {
    return value;
  }
  return { ...parsed.data, steps: mapSteps(parsed.data.steps, (step) => revealActionValue(step, reveal)) };
}

export function openSpecSecrets(spec: CaseSpec): CaseSpec {
  return revealSpecSecrets(spec, true) as CaseSpec;
}

export function scrubSecretPlaintext(text: string, prompt: CasePrompt): string {
  const secrets = collectPlainSecrets(prompt.what.steps);
  let next = text;
  for (const secret of secrets) {
    if (secret.length < 3) {
      continue;
    }
    next = next.split(secret).join(MASK);
  }
  return next;
}

function sealActionValue<T extends { intent: string; value?: string; secret?: boolean; as?: string }>(step: T): T {
  if (step.intent === "branch" || step.as === "file" || !step.secret || !step.value) {
    return step;
  }
  return { ...step, value: sealString(step.value, "step") };
}

function revealActionValue<T extends { intent: string; value?: string; secret?: boolean }>(
  step: T,
  reveal: boolean,
): T {
  if (step.intent === "branch" || !step.value) {
    return step;
  }
  if (isSealedSecret(step.value)) {
    if (reveal) {
      return { ...step, value: openString(step.value, "step"), secret: true };
    }
    return { ...step, value: MASK, secret: true };
  }
  if (step.secret && !reveal) {
    return { ...step, value: MASK };
  }
  return step;
}

function collectPlainSecrets(steps: CasePromptStep[]): string[] {
  const found: string[] = [];
  for (const step of steps) {
    if (step.intent === "branch") {
      found.push(...collectPlainSecrets(step.then), ...collectPlainSecrets(step.else));
      continue;
    }
    if (step.secret && step.value && !isSealedSecret(step.value)) {
      found.push(step.value);
    }
  }
  return found;
}

function mapSteps<T extends CasePromptStep | CaseSpecStep>(steps: T[], fn: (step: T) => T): T[] {
  return steps.map((step) => {
    if (step.intent === "branch") {
      const next = fn(step);
      return {
        ...next,
        then: mapSteps(step.then as T[], fn),
        else: mapSteps(step.else as T[], fn),
      };
    }
    return fn(step);
  });
}
