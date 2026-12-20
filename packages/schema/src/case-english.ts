import {
  casePromptSchema,
  type CasePrompt,
  type CasePromptActionStep,
  type CasePromptBranchStep,
  type CasePromptStep,
} from "./case-prompt";
import {
  CASE_SEVERITIES,
  parseGuardPhrase,
  parseCheckPhrase,
  splitGuardPrefix,
  splitTargetKind,
  isOpenConditional,
  type StepGuard,
} from "./case-spec";

type ActionIntent = CasePromptActionStep["intent"];

const INTENT_VERBS: Array<{
  verb: string;
  intent: ActionIntent;
}> = [
  { verb: "navigate", intent: "navigate" },
  { verb: "open", intent: "navigate" },
  { verb: "goto", intent: "navigate" },
  { verb: "go to", intent: "navigate" },
  { verb: "choose", intent: "choose" },
  { verb: "select", intent: "choose" },
  { verb: "pick", intent: "choose" },
  { verb: "set", intent: "set" },
  { verb: "fill", intent: "set" },
  { verb: "type", intent: "set" },
  { verb: "enter", intent: "set" },
  { verb: "submit", intent: "submit" },
  { verb: "save", intent: "submit" },
  { verb: "click", intent: "click" },
  // Menus that open when the pointer rests on them.
  { verb: "hover over", intent: "hover" },
  { verb: "hover on", intent: "hover" },
  { verb: "hover", intent: "hover" },
  { verb: "point to", intent: "hover" },
  { verb: "press", intent: "click" },
  { verb: "wait", intent: "wait" },
  { verb: "assert", intent: "assert" },
];

export function tryParseStructuredEnglish(text: string): CasePrompt | null {
  try {
    return parseStructuredEnglish(text);
  } catch {
    return null;
  }
}

export function parseStructuredEnglish(text: string): CasePrompt {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  if (!source) {
    throw new Error("Paste an English test case");
  }

  const { title, where, when, whenLabels, stepLines, expectLines, impliedRoute } = extractSections(source);
  if (!title) {
    throw new Error("Structured English needs a Case title");
  }

  const { steps, expectsFromSteps } = parseStepTree(stepLines);

  if (steps.length === 0) {
    throw new Error("Structured English needs at least one step");
  }

  if (impliedRoute) {
    for (const step of steps) {
      if (
        step.intent === "navigate" &&
        step.route &&
        !step.route.startsWith("/") &&
        !/^https?:\/\//i.test(step.route)
      ) {
        step.route = impliedRoute;
      }
    }
  }

  const route =
    where ||
    findPromptNavigateRoute(steps, (route) => route.startsWith("/")) ||
    impliedRoute ||
    findPromptNavigateRoute(steps) ||
    "/";

  const whenFields = mergeWhen(parseWhen(when), whenLabels);
  const expects = parseEnglishExpects([...expectLines, ...expectsFromSteps]);

  return casePromptSchema.parse({
    version: "1",
    where: { route },
    when: whenFields,
    what: {
      title,
      steps,
      expects,
    },
  });
}

function extractSections(text: string) {
  const lines = text.split("\n");
  let title = "";
  let where = "";
  let when = "";
  let impliedRoute = "";
  let mode: "none" | "when" | "steps" | "expects" = "none";
  const stepLines: string[] = [];
  const expectLines: string[] = [];
  const whenLabels: WhenLabels = { fixtures: [] };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }

    const pathInLine = trimmed.match(/`(\/[^`]+)`/) ?? trimmed.match(/\s(\/\S+)/);
    if (pathInLine?.[1] && !impliedRoute) {
      impliedRoute = pathInLine[1];
    }

    const caseMatch =
      trimmed.match(/^(?:#\s*)?(?:case|title):\s*(.+)$/i) ??
      (!title ? trimmed.match(/^#\s+(.+)$/) : null);
    if (caseMatch?.[1]) {
      title = caseMatch[1].trim();
      mode = "none";
      continue;
    }

    const whereMatch = trimmed.match(/^where:\s*(.+)$/i);
    if (whereMatch?.[1]) {
      where = whereMatch[1].trim();
      mode = "none";
      continue;
    }

    const whenMatch = trimmed.match(/^(?:when|setup):\s*(.+)$/i);
    if (whenMatch?.[1]) {
      when = whenMatch[1].trim();
      mode = "none";
      continue;
    }

    if (/^(?:when|setup):\s*$/i.test(trimmed)) {
      mode = "when";
      continue;
    }

    // `Persona: owner`, `Fixture: contact: Jane`, … under a When: header or on their own line.
    if (mode === "when" || mode === "none") {
      const label = stripListPrefix(trimmed).match(WHEN_LABEL);
      if (label?.[1] && label[2] !== undefined) {
        readWhenLabel(whenLabels, label[1], label[2]);
        continue;
      }
    }

    const whatInline = trimmed.match(/^(?:what|steps):\s+(.+)$/i);
    if (whatInline?.[1]) {
      mode = "steps";
      stepLines.push(stripListPrefix(whatInline[1]));
      continue;
    }

    if (/^(?:what|steps):\s*$/i.test(trimmed)) {
      mode = "steps";
      continue;
    }

    const expectInline = trimmed.match(/^(?:expect|expects|expected):\s+(.+)$/i);
    if (expectInline?.[1]) {
      mode = "expects";
      expectLines.push(stripListPrefix(expectInline[1]));
      continue;
    }

    if (/^(?:expect|expects|expected):\s*$/i.test(trimmed)) {
      mode = "expects";
      continue;
    }

    if (mode === "steps") {
      const last = stepLines.at(-1);
      const nextLine = stripListPrefix(trimmed);
      if (last && isOpenConditional(last) && !isBranchArm(nextLine)) {
        stepLines[stepLines.length - 1] = `${last} ${nextLine}`;
        continue;
      }
      if (isListItem(trimmed) || isStepStart(trimmed) || isBranchArm(nextLine)) {
        stepLines.push(nextLine);
        continue;
      }
    }
    if (mode === "expects" && isListItem(trimmed)) {
      expectLines.push(stripListPrefix(trimmed));
    }
  }

  return { title, where, when, whenLabels, stepLines, expectLines, impliedRoute };
}

const WHEN_LABEL =
  /^(persona|role|timing|fixtures?|severity|category|folder|viewport|device|saved login|use saved login)\s*:\s*(.*)$/i;

type WhenLabels = Omit<Partial<CasePrompt["when"]>, "fixtures"> & {
  fixtures: CasePrompt["when"]["fixtures"];
};

function readWhenLabel(labels: WhenLabels, rawKey: string, rawValue: string) {
  const key = rawKey.toLowerCase();
  const value = rawValue.trim();
  if (key === "fixture") {
    if (value) {
      labels.fixtures.push(parseFixture(value));
    }
    return;
  }
  if (key === "fixtures") {
    labels.fixtures.push(...splitComma(value).map(parseFixture));
    return;
  }
  if (!value) {
    return;
  }
  if (key === "persona" || key === "role") {
    labels.persona = value;
  } else if (key === "timing") {
    labels.timing = value;
  } else if (key === "category") {
    labels.category = value;
  } else if (key === "folder") {
    labels.folder = value;
  } else if (key === "viewport" || key === "device") {
    labels.viewport = value;
  } else if (key === "severity") {
    const severity = CASE_SEVERITIES.find((item) => item === value.toLowerCase());
    if (!severity) {
      throw new Error(`Severity must be ${CASE_SEVERITIES.join(", ")} (got "${value}")`);
    }
    labels.severity = severity;
  } else {
    if (/^(on|yes|true)$/i.test(value)) {
      labels.useSavedLogin = true;
    } else if (/^(off|no|false)$/i.test(value)) {
      labels.useSavedLogin = false;
    } else {
      throw new Error(`Saved login must be on or off (got "${value}")`);
    }
  }
}

/** Labeled lines win over the same field in a one-line `When: persona; timing; fixtures`. */
function mergeWhen(inline: CasePrompt["when"], labels: WhenLabels): CasePrompt["when"] {
  const { fixtures, ...fields } = labels;
  const merged: CasePrompt["when"] = { ...inline, fixtures: [...inline.fixtures, ...fixtures] };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      (merged as Record<string, unknown>)[key] = value;
    }
  }
  return merged;
}

function findPromptNavigateRoute(
  steps: CasePromptStep[],
  test?: (route: string) => boolean,
): string | undefined {
  for (const step of steps) {
    if (step.intent !== "navigate") {
      continue;
    }
    const route = step.route;
    if (!route || (test && !test(route))) {
      continue;
    }
    return route;
  }
  return undefined;
}

export function parseStepLines(lines: string[]): CasePromptStep[] {
  const merged: string[] = [];
  for (const raw of lines) {
    const last = merged.at(-1);
    if (last && isOpenConditional(last) && !isBranchArm(raw)) {
      merged[merged.length - 1] = `${last} ${raw}`;
    } else {
      merged.push(raw);
    }
  }
  return parseStepTree(merged).steps;
}

function parseStepTree(lines: string[]): {
  steps: CasePromptStep[];
  expectsFromSteps: string[];
} {
  const steps: CasePromptStep[] = [];
  const expectsFromSteps: string[] = [];
  let previousIf: StepGuard | undefined;
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line) {
      index += 1;
      continue;
    }
    if (isBranchBlock(line, lines[index + 1])) {
      const parsed = consumeBranch(lines, index);
      steps.push(parsed.branch);
      previousIf = undefined;
      index = parsed.nextIndex;
      continue;
    }
    if (/^(if|unless|otherwise|else|or else)\b/i.test(line)) {
      const parsed = parseEnglishSteps(line, previousIf);
      steps.push(...parsed.steps);
      previousIf = parsed.lastIf;
      index += 1;
      continue;
    }
    if (looksLikeExpect(line)) {
      expectsFromSteps.push(stripExpectPrefix(line));
      index += 1;
      continue;
    }
    const parsed = parseEnglishSteps(line, previousIf);
    steps.push(...parsed.steps);
    previousIf = parsed.lastIf;
    index += 1;
  }

  return { steps, expectsFromSteps };
}

function isBranchArm(line: string) {
  return /^(yes|no|then|else)\s*:/i.test(stripListPrefix(line));
}

function isBranchBlock(line: string, next?: string) {
  const cleaned = stripListPrefix(line);
  if (!/^if\b/i.test(cleaned)) {
    return false;
  }
  return Boolean(next && isBranchArm(next));
}

function consumeBranch(
  lines: string[],
  start: number,
): { branch: CasePromptBranchStep; nextIndex: number } {
  const header = stripListPrefix(lines[start] ?? "");
  const rest = header.replace(/^if\s+/i, "").replace(/:$/, "").trim();
  const check = parseGuardPhrase(rest);
  const then: CasePromptStep[] = [];
  const elseSteps: CasePromptStep[] = [];
  let arm: "then" | "else" | null = null;
  let previousIf: StepGuard | undefined;
  let index = start + 1;

  while (index < lines.length) {
    const line = lines[index];
    if (!line) {
      index += 1;
      continue;
    }
    const stripped = stripListPrefix(line);
    if (isBranchArm(stripped)) {
      const match = stripped.match(/^(yes|then|no|else)\s*:?\s*(.*)$/i);
      const nextArm: "then" | "else" = /^(yes|then)$/i.test(match?.[1] ?? "") ? "then" : "else";
      const current = arm === "then" ? then : elseSteps;
      if (arm === nextArm && current.length > 0) {
        break;
      }
      arm = nextArm;
      previousIf = undefined;
      const inline = match?.[2]?.trim();
      if (inline) {
        pushArmLine(arm === "then" ? then : elseSteps, inline, previousIf);
        previousIf = undefined;
      }
      index += 1;
      continue;
    }
    if (arm === null) {
      break;
    }
    if (isBranchBlock(stripped, lines[index + 1])) {
      const nested = consumeBranch(lines, index);
      (arm === "then" ? then : elseSteps).push(nested.branch);
      previousIf = undefined;
      index = nested.nextIndex;
      continue;
    }
    const parsed = parseEnglishSteps(stripped, previousIf);
    (arm === "then" ? then : elseSteps).push(...parsed.steps);
    previousIf = parsed.lastIf;
    index += 1;
  }

  return {
    branch: { intent: "branch", check, then, else: elseSteps },
    nextIndex: index,
  };
}

function pushArmLine(arm: CasePromptStep[], line: string, previousIf?: StepGuard) {
  if (looksLikeExpect(line) && !/^(if|unless)\b/i.test(line)) {
    arm.push({ intent: "assert", target: stripExpectPrefix(line) });
    return;
  }
  arm.push(...parseEnglishSteps(line, previousIf).steps);
}

function parseEnglishSteps(
  raw: string,
  previousIf?: StepGuard,
): { steps: CasePromptActionStep[]; lastIf?: StepGuard } {
  const split = splitGuardPrefix(raw, previousIf);
  const cleaned = split.body;
  const lower = cleaned.toLowerCase();
  const match = INTENT_VERBS.find(
    (item) => lower === item.verb || lower.startsWith(`${item.verb} `),
  );
  if (!match) {
    throw new Error(
      `Unknown step "${raw}". Start with Open, Click, Hover, Choose, Set, Submit, Wait, or Assert.`,
    );
  }

  const rest = cleaned.slice(match.verb.length).trim();
  const { rest: body, as: kind } = splitTargetKind(rest);
  const guards = {
    ...(split.if ? { if: split.if } : {}),
    ...(split.unless ? { unless: split.unless } : {}),
    ...(kind ? { as: kind } : {}),
  };
  if (match.intent === "choose") {
    const parts = body.split(/\s+and\s+/i).map((part) => part.trim()).filter(Boolean);
    if (parts.length > 1) {
      return {
        steps: parts.map((part) => ({
          intent: "choose" as const,
          ...splitTargetValue(part),
          ...guards,
        })),
        lastIf: split.lastIf,
      };
    }
  }

  return {
    steps: [{ ...stepFromIntent(match.intent, body), ...guards }],
    lastIf: split.lastIf,
  };
}

function stepFromIntent(intent: ActionIntent, rest: string): CasePromptActionStep {
  if (intent === "navigate") {
    const route = rest.match(/https?:\/\/\S+/)?.[0] ?? rest.match(/\/\S*/)?.[0];
    return { intent, route: route || rest || undefined };
  }
  if (intent === "submit") {
    return { intent, target: rest || undefined };
  }
  if (intent === "set" || intent === "choose") {
    return { intent, ...splitTargetValue(rest) };
  }
  if (intent === "wait") {
    // "wait for Saved" waits for "Saved".
    const what = waitTarget(rest);
    return { intent, target: what || undefined, value: /^\d+$/.test(what) ? what : undefined };
  }
  return { intent, target: rest || undefined };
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

function parseWhen(value: string): CasePrompt["when"] {
  if (!value.trim()) {
    return { fixtures: [] };
  }

  const chunks = value
    .split(/;/)
    .map((item) => item.trim())
    .filter(Boolean);
  let persona = "";
  let timing = "";
  const fixtureParts: string[] = [];

  if (chunks.length >= 2) {
    persona = chunks[0] ?? "";
    if (chunks.length >= 3) {
      timing = chunks[1] ?? "";
      fixtureParts.push(...splitComma(chunks.slice(2).join(";")));
    } else {
      fixtureParts.push(...splitComma(chunks[1] ?? ""));
    }
  } else {
    for (const item of splitComma(value)) {
      if (!persona && !looksLikeFixture(item)) {
        persona = item;
        continue;
      }
      fixtureParts.push(item);
    }
  }

  return {
    persona: persona || undefined,
    timing: timing || undefined,
    fixtures: fixtureParts.map(parseFixture),
  };
}

function parseFixture(item: string): CasePrompt["when"]["fixtures"][number] {
  const colon = item.indexOf(":");
  if (colon > 0) {
    return { kind: item.slice(0, colon).trim(), label: item.slice(colon + 1).trim() };
  }
  const space = item.indexOf(" ");
  if (space > 0 && looksLikeFixture(item)) {
    return { kind: item.slice(0, space).trim(), label: item.slice(space + 1).trim() };
  }
  return { kind: "data", label: item };
}

function looksLikeFixture(item: string) {
  return /^(contact|listing|data|user|record|account|workspace)\b/i.test(item);
}

function parseEnglishExpects(items: string[]): CasePrompt["what"]["expects"] {
  const expects: CasePrompt["what"]["expects"] = [];
  const texts: string[] = [];

  for (const item of items) {
    const cleaned = stripExpectPrefix(item);
    const normalized = cleaned.toLowerCase().replace(/[\s-]+/g, "_");
    if (normalized === "no_js_errors" || normalized === "no_javascript_errors") {
      expects.push({ kind: "no_js_errors" });
      continue;
    }
    if (/^(url|status|count)\s+/i.test(cleaned)) {
      expects.push(parseCheckPhrase(cleaned));
      continue;
    }
    const field = cleaned.match(/^(?:field|input)?\s*(.+?)\s+is\s+(.+)$/i);
    if (field?.[1] && field[2] && field[1].split(" ").length <= 3) {
      expects.push({
        kind: "field_or_text",
        target: field[1].trim(),
        value: field[2].trim(),
      });
      continue;
    }
    const quoted = [...cleaned.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    if (quoted.length > 0) {
      texts.push(...quoted.filter((item): item is string => Boolean(item)));
      continue;
    }
    const shows = cleaned.match(/\b(?:shows?|sees?|reads?|displays?)\s+(.+)$/i);
    if (shows?.[1]) {
      texts.push(
        ...shows[1]
          .split(/\s+and\s+/i)
          .map((part) => part.trim())
          .filter(Boolean),
      );
      continue;
    }
    texts.push(cleaned);
  }

  if (texts.length > 0) {
    expects.unshift({ kind: "visible_text", texts });
  }
  if (expects.length === 0) {
    expects.push({ kind: "no_js_errors" });
  }
  return expects;
}

function isStepStart(line: string) {
  const lower = stripListPrefix(line).toLowerCase();
  if (/^(if|unless|otherwise|else|or else)\b/.test(lower)) {
    return true;
  }
  return INTENT_VERBS.some(
    (item) => lower === item.verb || lower.startsWith(`${item.verb} `),
  );
}

function looksLikeExpect(line: string) {
  return /\b(reads?|shows?|sees?|displays?|expect)\b/i.test(line);
}

function stripExpectPrefix(line: string) {
  return line
    .replace(/^(?:status text|page|row or page|row)\s+/i, "")
    .replace(/^(?:reads?|shows?|sees?|displays?)\s+/i, "")
    // Unwrap one quoted phrase; leave `"A" and "B"` intact for the quoted-phrase match.
    .replace(/^"([^"]*)"$|^'([^']*)'$/, "$1$2")
    .trim();
}

function isListItem(line: string) {
  return /^\d+[.)]\s+/.test(line) || /^[-*]\s+/.test(line);
}

function stripListPrefix(line: string) {
  return line.replace(/^\d+[.)]\s+/, "").replace(/^[-*]\s+/, "").trim();
}

function splitComma(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** What a wait step waits for: "for Saved" is "Saved". */
export function waitTarget(text: string): string {
  return text.replace(/^for\s+/i, "").trim();
}
