import { describe, expect, it } from "vitest";
import { signInOriginFor, tenantRetryUrl } from "./login-recipe";

describe("signInOriginFor", () => {
  const login = "http://multi-crm.test/login";

  it("matches the login page itself", () => {
    expect(signInOriginFor("http://multi-crm.test/login?next=/x", login)).toBe("http://multi-crm.test");
    expect(signInOriginFor("http://multi-crm.test/login/", login)).toBe("http://multi-crm.test");
  });

  it("matches a tenant's own sign-in page on a subdomain, and signs in there", () => {
    expect(signInOriginFor("http://acme-corp.multi-crm.test/login", login)).toBe("http://acme-corp.multi-crm.test");
    expect(signInOriginFor("http://multi-crm.test/login", "http://app.multi-crm.test/login")).toBe("http://multi-crm.test");
  });

  it("ignores other pages and unrelated sites", () => {
    expect(signInOriginFor("http://acme-corp.multi-crm.test/dashboard", login)).toBeNull();
    expect(signInOriginFor("http://evil-multi-crm.test/login", login)).toBeNull();
    expect(signInOriginFor("https://multi-crm.test/login", login)).toBeNull();
    expect(signInOriginFor("not a url", login)).toBeNull();
  });
});

describe("tenantRetryUrl", () => {
  it("asks for the same page on the tenant's host when sent to its home", () => {
    expect(tenantRetryUrl("http://multi-crm.test/crm/deals?q=1", "http://acme-corp.multi-crm.test/dashboard")).toBe(
      "http://acme-corp.multi-crm.test/crm/deals?q=1",
    );
  });

  it("leaves same-host redirects, landed pages and other sites alone", () => {
    expect(tenantRetryUrl("http://multi-crm.test/crm/deals", "http://multi-crm.test/dashboard")).toBeNull();
    expect(tenantRetryUrl("http://multi-crm.test/crm/deals", "http://acme-corp.multi-crm.test/crm/deals")).toBeNull();
    expect(tenantRetryUrl("http://multi-crm.test/crm/deals", "http://other.test/dashboard")).toBeNull();
    expect(tenantRetryUrl("http://acme.multi-crm.test/x", "http://multi-crm.test/dashboard")).toBeNull();
  });
});
