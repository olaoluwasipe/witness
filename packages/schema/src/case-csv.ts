import {
  casePromptSchema,
  type CasePrompt,
} from "./case-prompt";
import {
  CASE_SEVERITIES,
  parseCheckPhrase,
  splitGuardPrefix,
  splitTargetKind,
  isOpenConditional,
  type CaseSeverity,
  type StepGuard,
} from "./case-spec";

const INTENTS = [
  "navigate",
  "choose",
  "set",
  "submit",
  "click",
  "assert",
  "wait",
] as const;

const HEADER_ALIASES: Record<string, keyof CsvCaseRow> = {
  title: "title",
  name: "title",
  case: "title",
  what: "title",
  route: "route",
  where: "route",
  page: "route",
  url: "route",
  path: "route",
  persona: "persona",
  role: "persona",
  when: "persona",
  timing: "timing",
  fixtures: "fixtures",
  data: "fixtures",
  steps: "steps",
  actions: "steps",
  what_steps: "steps",
  expects: "expects",
  expect: "expects",
  expected: "expects",
  assertions: "expects",
  severity: "severity",
  category: "category",
};

type CsvCaseRow = {
  title: string;
  route: string;
  persona: string;
  timing: string;
  fixtures: string;
  steps: string;
  expects: string;
  severity: string;
  category: string;
};

export const SAMPLE_CASES_CSV = [
  "title,route,persona,timing,fixtures,steps,expects,severity,category",
  "hello,/fixtures/hello.html,anonymous visitor,,,navigate /fixtures/hello.html | click Say hello,Hello from WitnessAI,,",
  'Sign in as owner,/login,owner,business hours,seeded owner account,"navigate /login | set Email = owner@example.com | set Password = secret | submit Sign in",Dashboard,high,scope',
  'Create a contact,/contacts,sales rep,,seeded workspace,"navigate /contacts | click New contact | set Name = Ada Lovelace | submit Save",Ada Lovelace,medium,ui-parity',
].join("\n");

export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let inQuotes = false;

  const pushRow = () => {
    if (row.some((cell) => cell.trim() !== "") || field.trim() !== "") {
      row.push(field);
      rows.push(row);
    }
    row = [];
    field = "";
  };

  while (i < source.length) {
    const char = source[i];
    if (char === undefined) {
      break;
    }
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (char === delimiter) {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") {
        i += 1;
      }
      pushRow();
      i += 1;
      continue;
    }
    field += char;
    i += 1;
  }

  if (field.length > 0 || row.length > 0) {
    pushRow();
  }

  return rows;
}

export function detectDelimiter(text: string): "," | "\t" {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const header = source.split(/\r?\n/, 1)[0] ?? "";
  let commas = 0;
  let tabs = 0;
  let inQuotes = false;
  for (let i = 0; i < header.length; i += 1) {
    const char = header[i];
    if (char === '"') {
      if (inQuotes && header[i + 1] === '"') {
        i += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) {
      continue;
    }
    if (char === ",") {
      commas += 1;
    } else if (char === "\t") {
      tabs += 1;
    }
  }
  return tabs > commas ? "\t" : ",";
}

export function parseCaseIngest(input: unknown): CasePrompt[] {
  if (typeof input === "string") {
    return parseCaseCsv(input);
  }
  if (Array.isArray(input)) {
    return input.map((item, index) => {
      const parsed = casePromptSchema.safeParse(item);
      if (!parsed.success) {
        throw new Error(`Case ${index + 1} is not a valid What/When/Where prompt`);
      }
      return parsed.data;
    });
  }
  if (input && typeof input === "object") {
    const record = input as Record<string, unknown>;
    if (typeof record.csv === "string") {
      return parseCaseCsv(record.csv);
    }
    if (Array.isArray(record.cases)) {
      return parseCaseIngest(record.cases);
    }
  }
  const single = casePromptSchema.safeParse(input);
  if (single.success) {
    return [single.data];
  }
  throw new Error("Upload a CSV of test cases, or a What/When/Where JSON file");
}

export function parseCaseCsv(text: string): CasePrompt[] {
  const table = parseCsv(text);
  if (table.length < 2) {
    throw new Error("CSV needs a header row and at least one test case");
  }

  const headers = table[0].map((header) => header.trim().toLowerCase());
  const columns = headers.map((header) => {
    if (!header) {
      return null;
    }
    const key = HEADER_ALIASES[header];
    if (!key) {
      return null;
    }
    return key;
  });

  if (!columns.includes("title")) {
    throw new Error("CSV needs a title column");
  }

  const prompts: CasePrompt[] = [];
  const errors: string[] = [];

  table.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const row: CsvCaseRow = {
      title: "",
      route: "",
      persona: "",
      timing: "",
      fixtures: "",
      steps: "",
      expects: "",
      severity: "",
      category: "",
    };
    columns.forEach((column, columnIndex) => {
      if (!column) {
        return;
      }
      row[column] = (cells[columnIndex] ?? "").trim();
    });

    try {
      prompts.push(rowToPrompt(row));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid row";
      errors.push(`Row ${line}: ${message}`);
    }
  });

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }
  if (prompts.length === 0) {
    throw new Error("CSV did not contain any test cases");
  }
  return prompts;
}

function rowToPrompt(row: CsvCaseRow): CasePrompt {
  if (!row.title) {
    throw new Error("title is required");
  }

  const steps: CasePrompt["what"]["steps"] = [];
  let previousIf: StepGuard | undefined;
  const merged: string[] = [];
  for (const raw of splitList(row.steps)) {
    const last = merged.at(-1);
    if (last && isOpenConditional(last)) {
      merged[merged.length - 1] = `${last} ${raw}`;
    } else {
      merged.push(raw);
    }
  }
  for (const raw of merged) {
    const parsed = parseStep(raw, previousIf);
    steps.push(parsed.step);
    previousIf = parsed.lastIf;
  }
  const navigate = steps.find((step) => step.intent === "navigate");
  const route =
    row.route ||
    (navigate && navigate.intent === "navigate" ? navigate.route : undefined) ||
    "/";
  if (steps.length === 0) {
    steps.push({ intent: "navigate", route });
  }

  return casePromptSchema.parse({
    version: "1",
    where: { route },
    when: {
      persona: row.persona || undefined,
      timing: row.timing || undefined,
      fixtures: parseFixtures(row.fixtures),
      ...(parseSeverity(row.severity) ? { severity: parseSeverity(row.severity) } : {}),
      ...(row.category.trim() ? { category: row.category.trim() } : {}),
    },
    what: {
      title: row.title,
      steps,
      expects: parseExpects(row.expects),
    },
  });
}

function splitList(value: string): string[] {
  if (!value.trim()) {
    return [];
  }
  return value
    .split(/\r?\n|\s*\|\s*/)
    .map((item) => item.replace(/^\d+[.)]\s*/, "").trim())
    .filter(Boolean);
}

function parseStep(
  raw: string,
  previousIf?: StepGuard,
): { step: CasePrompt["what"]["steps"][number]; lastIf?: StepGuard } {
  const split = splitGuardPrefix(raw, previousIf);
  const intent = INTENTS.find((item) =>
    split.body.toLowerCase().startsWith(item),
  );
  if (!intent) {
    throw new Error(
      `Unknown step "${raw}". Start with navigate, click, choose, set, submit, wait, or assert.`,
    );
  }
  const rest = split.body.slice(intent.length).trim();
  const { rest: body, as: kind } = splitTargetKind(rest);
  const guards = {
    ...(split.if ? { if: split.if } : {}),
    ...(split.unless ? { unless: split.unless } : {}),
    ...(kind ? { as: kind } : {}),
  };
  if (intent === "navigate") {
    return { step: { intent, route: body || undefined, ...guards }, lastIf: split.lastIf };
  }
  if (intent === "set" || intent === "choose") {
    return { step: { intent, ...splitTargetValue(body), ...guards }, lastIf: split.lastIf };
  }
  return { step: { intent, target: body || undefined, ...guards }, lastIf: split.lastIf };
}

function splitTargetValue(rest: string): { target?: string; value?: string } {
  if (!rest) {
    return {};
  }
  const eq = rest.split(/\s*=\s*/);
  if (eq.length >= 2) {
    return { target: eq[0], value: eq.slice(1).join("=") };
  }
  const space = rest.indexOf(" ");
  if (space === -1) {
    return { target: rest };
  }
  return { target: rest.slice(0, space), value: rest.slice(space + 1) };
}

function parseFixtures(value: string): CasePrompt["when"]["fixtures"] {
  return splitList(value).map((item) => {
    const colon = item.indexOf(":");
    if (colon > 0) {
      return {
        kind: item.slice(0, colon).trim(),
        label: item.slice(colon + 1).trim(),
      };
    }
    return { kind: "data", label: item };
  });
}

function parseExpects(value: string): CasePrompt["what"]["expects"] {
  const items = splitList(value);
  if (items.length === 0) {
    return [{ kind: "no_js_errors" }];
  }

  const expects: CasePrompt["what"]["expects"] = [];
  const texts: string[] = [];

  for (const item of items) {
    const normalized = item.toLowerCase().replace(/[\s-]+/g, "_");
    if (normalized === "no_js_errors" || normalized === "no_javascript_errors") {
      expects.push({ kind: "no_js_errors" });
      continue;
    }
    const status = item.match(/^status\s+/i);
    const url = item.match(/^url\s+/i);
    const count = item.match(/^count\s+/i);
    if (status || url || count) {
      expects.push(parseCheckPhrase(item));
      continue;
    }
    const field = item.match(/^(?:field|input)\s+(.+?)\s*=\s*(.+)$/i);
    if (field) {
      expects.push({
        kind: "field_or_text",
        target: field[1] ?? "",
        value: field[2] ?? "",
      });
      continue;
    }
    texts.push(item);
  }

  if (texts.length > 0) {
    expects.unshift({ kind: "visible_text", texts });
  }
  if (expects.length === 0) {
    expects.push({ kind: "no_js_errors" });
  }
  return expects;
}

function parseSeverity(value: string): CaseSeverity | undefined {
  const normalized = value.trim().toLowerCase();
  return CASE_SEVERITIES.find((item) => item === normalized);
}

export function isCsvUpload(filename: string, type?: string, body?: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || type?.includes("csv") || type?.includes("tab-separated")) {
    return true;
  }
  if (body && !body.trimStart().startsWith("{") && !body.trimStart().startsWith("[")) {
    const header = body.split(/\r?\n/, 1)[0] ?? "";
    return /\btitle\b/i.test(header) && (body.includes(",") || body.includes("\t"));
  }
  return false;
}
