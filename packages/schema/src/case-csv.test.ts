import { describe, expect, it } from "vitest";
import {
  caseExternalId,
  detectDelimiter,
  isCsvUpload,
  parseCaseCsvRecords,
  parseCaseIngestRecords,
  parseCsv,
  SAMPLE_CASES_CSV,
} from "./case-csv";

describe("parseCsv", () => {
  it("handles quoted commas, escaped quotes, and newlines inside quotes", () => {
    expect(parseCsv('a,b,c\n"x, y","say ""hi""","line 1\nline 2"\n')).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line 1\nline 2"],
    ]);
  });

  it("handles CRLF rows", () => {
    expect(parseCsv("a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("detects tab-separated headers, ignoring commas in quotes", () => {
    expect(detectDelimiter("title\tsteps\troute")).toBe("\t");
    expect(detectDelimiter('title,steps,"a\tb"')).toBe(",");
    expect(detectDelimiter("﻿title\tsteps")).toBe("\t");
  });
});

describe("parseCaseCsvRecords", () => {
  it("parses every sample row", () => {
    const records = parseCaseCsvRecords(SAMPLE_CASES_CSV);
    expect(records.map((record) => record.externalId)).toEqual([
      "hello",
      "login-owner",
      "sales-cannot-open-admin",
      "dismiss-cookie-banner",
      "attach-invoice",
    ]);
  });

  it("maps a full row to a prompt", () => {
    const [record] = parseCaseCsvRecords(
      [
        "externalId,title,route,persona,timing,fixtures,steps,expects,severity,category,folder,viewport",
        'login-owner,Sign in,/login,owner,business hours,"account: owner | seeded org","navigate /login | set Email = a@b.co | submit Sign in","Dashboard | field Plan = Pro | url /home | no js errors",HIGH,scope,RBAC,iphone-13',
      ].join("\n"),
    );
    expect(record).toEqual({
      externalId: "login-owner",
      prompt: {
        version: "1",
        where: { route: "/login" },
        when: {
          persona: "owner",
          timing: "business hours",
          fixtures: [
            { kind: "account", label: "owner" },
            { kind: "data", label: "seeded org" },
          ],
          severity: "high",
          category: "scope",
          folder: "RBAC",
          viewport: "iphone-13",
        },
        what: {
          title: "Sign in",
          steps: [
            { intent: "navigate", route: "/login" },
            { intent: "set", target: "Email", value: "a@b.co" },
            { intent: "submit", target: "Sign in" },
          ],
          expects: [
            { kind: "visible_text", texts: ["Dashboard"] },
            { kind: "field_or_text", target: "Plan", value: "Pro" },
            { kind: "url", value: "/home", match: "contains" },
            { kind: "no_js_errors" },
          ],
        },
      },
    });
  });

  it("accepts header aliases and TSV", () => {
    const [record] = parseCaseCsvRecords("Name\tPath\tActions\tRole\tGroup\nOpen deals\t/deals\tclick New\tsales\tCRM");
    expect(record?.externalId).toBe("open-deals");
    expect(record?.prompt.where.route).toBe("/deals");
    expect(record?.prompt.when.persona).toBe("sales");
    expect(record?.prompt.when.folder).toBe("CRM");
    expect(record?.prompt.what.steps).toEqual([{ intent: "click", target: "New" }]);
  });

  it("adds a navigate to the route when there are no steps", () => {
    const [record] = parseCaseCsvRecords("title,route\nHome loads,/home");
    expect(record?.prompt.what.steps).toEqual([{ intent: "navigate", route: "/home" }]);
    expect(record?.prompt.what.expects).toEqual([{ kind: "no_js_errors" }]);
  });

  it("parses If blocks and Otherwise across `|`", () => {
    const [block, otherwise] = parseCaseCsvRecords(
      [
        "title,steps",
        'Cookies,"navigate /d | If Accept cookies | Yes: click Accept cookies | No: click Continue"',
        // Regression: a step after Otherwise used to fail the whole row.
        'Contact,"If Jane is visible: click Jane | Otherwise click Add | click Save"',
      ].join("\n"),
    );
    expect(block?.prompt.what.steps[1]).toMatchObject({ intent: "branch" });
    expect(otherwise?.prompt.what.steps).toEqual([
      { intent: "click", target: "Jane", if: { kind: "visible_text", texts: ["Jane"] } },
      { intent: "click", target: "Add", unless: { kind: "visible_text", texts: ["Jane"] } },
      { intent: "click", target: "Save" },
    ]);
  });

  it("ignores unknown severities and extra columns", () => {
    const [record] = parseCaseCsvRecords("title,severity,notes\nA,critical,whatever");
    expect(record?.prompt.when.severity).toBeUndefined();
  });

  it("reports every bad row with its line number", () => {
    expect(() =>
      parseCaseCsvRecords("externalId,title,steps\na,First,click A\n,,click B\na,Again,click C\nb,Bad,dance"),
    ).toThrow(
      [
        "Row 3: title is required",
        'Row 4: duplicate externalId "a" (also row 2)',
        'Row 5: Unknown step "dance". Start with Open, Click, Hover, Choose, Set, Submit, Wait, or Assert.',
      ].join("\n"),
    );
  });

  it("rejects files without a title column or rows", () => {
    expect(() => parseCaseCsvRecords("route\n/a")).toThrow("CSV needs a title column");
    expect(() => parseCaseCsvRecords("title")).toThrow("header row and at least one test case");
  });
});

describe("caseExternalId", () => {
  it("slugs ids", () => {
    expect(caseExternalId("  Login: Owner (RBAC) ")).toBe("login-owner-rbac");
  });

  it("rejects empty and over-long ids", () => {
    expect(() => caseExternalId("!!!")).toThrow("externalId is required");
    expect(() => caseExternalId("a".repeat(201))).toThrow("externalId is too long");
  });
});

describe("parseCaseIngestRecords", () => {
  const prompt = {
    version: "1",
    where: { route: "/" },
    when: { fixtures: [] },
    what: { title: "Home", steps: [{ intent: "navigate", route: "/" }], expects: [{ kind: "no_js_errors" }] },
  };

  it("accepts CSV text, { csv }, a prompt, an array, and { cases }", () => {
    expect(parseCaseIngestRecords("title\nHome")[0]?.externalId).toBe("home");
    expect(parseCaseIngestRecords({ csv: "title\nHome" })[0]?.externalId).toBe("home");
    expect(parseCaseIngestRecords(prompt)).toEqual([{ prompt, externalId: "home" }]);
    expect(parseCaseIngestRecords([{ externalId: "Custom Id", prompt }])[0]?.externalId).toBe("custom-id");
    expect(parseCaseIngestRecords({ cases: [prompt] })).toHaveLength(1);
  });

  it("names the bad entry", () => {
    expect(() => parseCaseIngestRecords([prompt, { nope: true }])).toThrow("Case 2 is not a valid");
    expect(() => parseCaseIngestRecords(42)).toThrow("Upload a CSV of test cases");
  });
});

describe("isCsvUpload", () => {
  it("recognises CSV by name, type, or a title header", () => {
    expect(isCsvUpload("cases.CSV")).toBe(true);
    expect(isCsvUpload("cases", "text/tab-separated-values")).toBe(true);
    expect(isCsvUpload("upload", undefined, "title,steps\nA,click B")).toBe(true);
    expect(isCsvUpload("upload.json", "application/json", '{"title":"x"}')).toBe(false);
  });
});
