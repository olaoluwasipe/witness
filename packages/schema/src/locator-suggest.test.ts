import { describe, expect, it } from "vitest";
import { locatorSimilarity, rankLocatorSuggestions } from "./locator-suggest";

describe("locator suggestions", () => {
  const page = [
    { name: "Sign in", kind: "button" as const },
    { name: "Sign up", kind: "link" as const },
    { name: "Forgot password?", kind: "link" as const },
    { name: "Email address", kind: "textbox" as const },
    { name: "Password", kind: "textbox" as const },
    { name: "Welcome back to Acme. Please sign in to continue to your dashboard and reports.", kind: "text" as const },
  ];

  it("finds a renamed button", () => {
    const [first] = rankLocatorSuggestions("Log in", page, { wanted: "click" });
    expect(first?.target).toBe("Sign in");
  });

  it("finds a near-miss spelling first", () => {
    const ranked = rankLocatorSuggestions("Sign-In", [...page, { name: "Sign In", kind: "button" }], { wanted: "click" });
    // Same text after normalising is left out: the step already tried it.
    expect(ranked.map((item) => item.target)).not.toContain("Sign In");
    expect(rankLocatorSuggestions("Signin", page, { wanted: "click" })[0]?.target).toBe("Sign in");
  });

  it("prefers fields for a set step", () => {
    const [first] = rankLocatorSuggestions("Email", page, { wanted: "fill" });
    expect(first).toMatchObject({ target: "Email address", kind: "textbox" });
  });

  it("drops weak matches and long text", () => {
    expect(rankLocatorSuggestions("Export CSV", page)).toEqual([]);
    expect(rankLocatorSuggestions("continue to your dashboard", page).map((item) => item.kind)).not.toContain("text");
  });

  it("dedupes names and caps the list", () => {
    const many = Array.from({ length: 10 }, (_, index) => ({ name: `Save draft ${index}`, kind: "button" as const }));
    const ranked = rankLocatorSuggestions("Save draft", [...many, { name: "Save draft 1", kind: "text" }]);
    expect(ranked).toHaveLength(3);
    expect(new Set(ranked.map((item) => item.target)).size).toBe(3);
  });

  it("scores substrings highly", () => {
    expect(locatorSimilarity("Save", "Save changes")).toBeGreaterThan(0.7);
    expect(locatorSimilarity("Delete", "Archive")).toBeLessThan(0.5);
  });
});
