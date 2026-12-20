import { describe, expect, it } from "vitest";
import { applyRecordEvents, clickStep, isTextField, opensOptionList, recordCommandSchema, recordedKind, recordedStepLabel, setStep, shouldReplaceLast, type RecordedElement } from "./record";

const el = (over: Partial<RecordedElement>): RecordedElement => ({
  tag: "div",
  role: null,
  inputType: null,
  name: null,
  testId: null,
  ...over,
});

describe("recording", () => {
  it("names the kind of what was clicked", () => {
    expect(recordedKind(el({ tag: "button" }))).toBe("button");
    expect(recordedKind(el({ tag: "a" }))).toBe("link");
    expect(recordedKind(el({ tag: "input", inputType: "checkbox" }))).toBe("checkbox");
    expect(recordedKind(el({ tag: "input", inputType: "email" }))).toBe("textbox");
    expect(recordedKind(el({ tag: "select" }))).toBe("select");
    expect(recordedKind(el({ role: "menuitem" }))).toBe("button");
    expect(recordedKind(el({ tag: "span" }))).toBeUndefined();
  });

  it("records clicks on controls but not on fields", () => {
    expect(clickStep(el({ tag: "button" }), "Sign in")).toEqual({ intent: "click", target: "Sign in", as: "button" });
    expect(clickStep(el({ tag: "span" }), "Pricing")).toEqual({ intent: "click", target: "Pricing" });
    expect(clickStep(el({ tag: "input", inputType: "text" }), "Email")).toBeNull();
    expect(clickStep(el({ tag: "select" }), "Plan")).toBeNull();
    expect(clickStep(el({ tag: "button" }), null)).toBeNull();
  });

  it("marks password typing secret and merges typing into one step", () => {
    const password = setStep(el({ tag: "input", inputType: "password" }), "Password", "hunter2");
    expect(password).toEqual({ intent: "set", target: "Password", value: "hunter2", secret: true });
    expect(recordedStepLabel(password)).toBe("Set Password to ••••");
    const first = setStep(el({ tag: "input", inputType: "email" }), "Email", "a");
    const second = setStep(el({ tag: "input", inputType: "email" }), "Email", "ab");
    expect(shouldReplaceLast(first, second)).toBe(true);
    expect(shouldReplaceLast(password, second)).toBe(false);
    // Typing to filter a dropdown, then picking: the pick replaces the filter text.
    const filter = { intent: "set" as const, target: "Company", value: "Farm" };
    expect(shouldReplaceLast(filter, { intent: "choose", target: "Company", value: "Farmkart Foods" })).toBe(true);
    expect(shouldReplaceLast(filter, { intent: "choose", target: "Owner", value: "Ada" })).toBe(false);
    expect(shouldReplaceLast({ intent: "click", target: "Company" }, { intent: "choose", target: "Company", value: "X" })).toBe(false);
    const steps = applyRecordEvents([], [
      { kind: "step", step: first },
      { kind: "replace", step: second },
      { kind: "error", message: "x" },
      { kind: "step", step: { intent: "click", target: "Go" } },
    ]);
    expect(steps.map(recordedStepLabel)).toEqual(["Set Email to ab", "Click Go"]);
    expect(recordedStepLabel({ intent: "set", target: "Attach receipt", value: "invoice.pdf", as: "file" })).toBe(
      "Upload invoice.pdf to Attach receipt",
    );
  });

  it("accepts only known commands", () => {
    expect(recordCommandSchema.safeParse({ type: "click", x: 0.5, y: 0.2 }).success).toBe(true);
    expect(recordCommandSchema.safeParse({ type: "click", x: 2, y: 0 }).success).toBe(false);
    expect(recordCommandSchema.safeParse({ type: "press", key: "F12" }).success).toBe(false);
    expect(recordCommandSchema.safeParse({ type: "eval", code: "x" }).success).toBe(false);
  });

  it("treats page-drawn dropdowns, not native selects, as option lists", () => {
    const el = (over: object) => ({ tag: "div", role: null, inputType: null, name: "Team size", testId: null, ...over });
    expect(opensOptionList(el({ role: "combobox" }))).toBe(true);
    expect(opensOptionList(el({ tag: "button", popup: "listbox" }))).toBe(true);
    expect(opensOptionList(el({ role: "listbox" }))).toBe(true);
    expect(opensOptionList(el({ tag: "select", role: "combobox" }))).toBe(false);
    expect(opensOptionList(el({ tag: "button", popup: "menu" }))).toBe(false);
  });

  it("lets you type into a filterable dropdown, but not a plain one", () => {
    const el = (over: object) => ({ tag: "input", role: "combobox", inputType: "text", name: "Country", testId: null, ...over });
    expect(isTextField(el({}))).toBe(true);
    expect(opensOptionList(el({}))).toBe(true);
    expect(isTextField(el({ tag: "div", inputType: null }))).toBe(false);
    expect(isTextField(el({ inputType: "checkbox" }))).toBe(false);
  });
});
