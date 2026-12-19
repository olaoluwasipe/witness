import { describe, expect, it } from "vitest";
import { isSlackWebhookUrl, slackSuiteMessage } from "./slack";

const failing = {
  status: "failed",
  productName: "Acme <CRM>",
  productUrl: "https://witness.example/products/p1",
  total: 3,
  passed: 1,
  failures: [
    { title: "Sign in", externalId: "login", step: "step 2", reason: "Could not find \"Log in\"", shareUrl: "https://w/share/wsh_a" },
  ],
  flaky: [{ title: "Home", externalId: null, attempts: 2 }],
  imageUrl: "https://w/api/share/wsh_a/thumbnail",
};

describe("slackSuiteMessage", () => {
  it("leads with the failure count and links each failure", () => {
    const message = slackSuiteMessage(failing);
    expect(message.text).toBe("❌ Acme &lt;CRM&gt;: 1 of 3 cases failed");
    const body = JSON.stringify(message.blocks);
    expect(body).toContain("<https://w/share/wsh_a|watch>");
    expect(body).toContain("step 2: Could not find");
    const tried = slackSuiteMessage({
      ...failing,
      failures: [{ ...failing.failures[0]!, reason: 'Could not find "Log in". Tried getByRole(button, Log in), getByText(Log in). Did you mean "Sign in"?' }],
    });
    expect(JSON.stringify(tried.blocks)).toContain('Could not find \\"Log in\\". Did you mean \\"Sign in\\"?');
    expect(body).toContain('"image_url":"https://w/api/share/wsh_a/thumbnail"');
    expect(body).toContain("passed on attempt 2");
    expect(body).toContain("<https://witness.example/products/p1|Open in Witness>");
  });

  it("says when a product is fixed", () => {
    const message = slackSuiteMessage({ ...failing, status: "passed", passed: 3, failures: [], flaky: [], fixed: true });
    expect(message.text).toBe("✅ Acme &lt;CRM&gt;: all 3 cases pass again");
    expect(slackSuiteMessage({ ...failing, status: "passed", total: 1, passed: 1, failures: [], flaky: [], fixed: true }).text).toBe(
      "✅ Acme &lt;CRM&gt;: the case passes again",
    );
    expect(message.blocks).toHaveLength(2);
  });

  it("caps long lists", () => {
    const failures = Array.from({ length: 8 }, (_, index) => ({ title: `Case ${index}`, externalId: null, step: null, reason: "x" }));
    const body = JSON.stringify(slackSuiteMessage({ ...failing, failures, total: 8, passed: 0 }).blocks);
    expect(body).toContain("…and 3 more");
    expect(body).not.toContain("Case 6");
  });
});

describe("isSlackWebhookUrl", () => {
  it("accepts only Slack's webhook host over https", () => {
    expect(isSlackWebhookUrl("https://hooks.slack.com/services/T0/B0/xyz")).toBe(true);
    expect(isSlackWebhookUrl("http://hooks.slack.com/services/T0/B0/xyz")).toBe(false);
    expect(isSlackWebhookUrl("https://hooks.slack.com.evil.test/services/x")).toBe(false);
    expect(isSlackWebhookUrl("https://169.254.169.254/latest")).toBe(false);
    expect(isSlackWebhookUrl("http://localhost:39300/hook")).toBe(false);
    expect(isSlackWebhookUrl("http://localhost:39300/hook", { allowLocal: true })).toBe(true);
    expect(isSlackWebhookUrl("not a url")).toBe(false);
  });
});
