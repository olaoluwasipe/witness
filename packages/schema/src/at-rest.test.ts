import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isSealedSecret,
  openSpecSecrets,
  openString,
  revealPromptSecrets,
  scrubSecretPlaintext,
  sealPromptSecrets,
  sealSpecSecrets,
  sealString,
} from "./at-rest";
import { compilePromptToSpec, type CasePrompt } from "./case-prompt";

const KEY = "0".repeat(63) + "1";

const prompt: CasePrompt = {
  version: "1",
  where: { route: "/login" },
  when: { fixtures: [] },
  what: {
    title: "Sign in",
    steps: [
      { intent: "set", target: "Email", value: "a@b.co" },
      { intent: "set", target: "Password", value: "hunter2", secret: true },
      { intent: "set", target: "Avatar", value: "me.png", as: "file", secret: true },
      {
        intent: "branch",
        check: { kind: "visible_text", texts: ["2FA"] },
        then: [{ intent: "set", target: "Code", value: "123456", secret: true }],
        else: [],
      },
    ],
    expects: [{ kind: "no_js_errors" }],
  },
};

describe("with DATA_ENCRYPTION_KEY", () => {
  beforeEach(() => vi.stubEnv("DATA_ENCRYPTION_KEY", KEY));
  afterEach(() => vi.unstubAllEnvs());

  it("seals and opens a string", () => {
    const sealed = sealString("hunter2");
    expect(isSealedSecret(sealed)).toBe(true);
    expect(sealed).not.toContain("hunter2");
    expect(sealString(sealed)).toBe(sealed);
    expect(openString(sealed)).toBe("hunter2");
  });

  it("uses a fresh IV each time", () => {
    expect(sealString("same")).not.toBe(sealString("same"));
  });

  it("refuses a value sealed for another purpose or tampered with", () => {
    const sealed = sealString("hunter2", "login");
    expect(() => openString(sealed, "step")).toThrow();
    const tampered = `${sealed.slice(0, -2)}${sealed.endsWith("AA") ? "BB" : "AA"}`;
    expect(() => openString(tampered, "login")).toThrow();
  });

  it("refuses to open without the right key", () => {
    const sealed = sealString("hunter2");
    vi.stubEnv("DATA_ENCRYPTION_KEY", "another key");
    expect(() => openString(sealed)).toThrow();
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    expect(() => openString(sealed)).toThrow("DATA_ENCRYPTION_KEY is required");
  });

  it("seals only secret, non-file step values, including inside If blocks", () => {
    const sealed = sealPromptSecrets(prompt);
    const [email, password, avatar, branch] = sealed.what.steps;
    expect(email).toEqual(prompt.what.steps[0]);
    expect(avatar).toEqual(prompt.what.steps[2]);
    expect(isSealedSecret((password as { value: string }).value)).toBe(true);
    expect(branch?.intent === "branch" && isSealedSecret(branch.then[0]?.intent !== "branch" ? (branch.then[0]?.value ?? "") : "")).toBe(true);
  });

  it("masks secrets for viewers and reveals them for editors", () => {
    const sealed = sealPromptSecrets(prompt);
    const masked = revealPromptSecrets(sealed, false) as CasePrompt;
    expect(masked.what.steps[1]).toMatchObject({ value: "••••", secret: true });
    const revealed = revealPromptSecrets(sealed, true) as CasePrompt;
    expect(revealed.what.steps[1]).toMatchObject({ value: "hunter2", secret: true });
  });

  it("opens a sealed spec for the worker", () => {
    const spec = compilePromptToSpec(prompt);
    expect(openSpecSecrets(sealSpecSecrets(spec))).toEqual(spec);
  });
});

describe("without DATA_ENCRYPTION_KEY", () => {
  beforeEach(() => vi.stubEnv("DATA_ENCRYPTION_KEY", ""));
  afterEach(() => vi.unstubAllEnvs());

  it("stores plaintext but still masks it for viewers", () => {
    expect(sealString("hunter2")).toBe("hunter2");
    const masked = revealPromptSecrets(sealPromptSecrets(prompt), false) as CasePrompt;
    expect(masked.what.steps[1]).toMatchObject({ value: "••••" });
    expect(masked.what.steps[0]).toMatchObject({ value: "a@b.co" });
  });
});

describe("scrubSecretPlaintext", () => {
  it("masks secret values in pasted English", () => {
    expect(scrubSecretPlaintext("set Password = hunter2 then code 123456", prompt)).toBe(
      "set Password = •••• then code ••••",
    );
  });
});
