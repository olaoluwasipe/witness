import {
  casePromptSchema,
  promptToSourceEnglish,
  type CasePrompt,
} from "@witnessai/schema";
import { PARSE_PROMPT_VERSION } from "@/lib/parse-case";

export type CaseWrite = {
  prompt: CasePrompt;
  sourceEnglish?: string;
};

export function readCaseWrite(body: unknown): CaseWrite | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (!("prompt" in record)) {
    return null;
  }
  const parsed = casePromptSchema.safeParse(record.prompt);
  if (!parsed.success) {
    return null;
  }
  return {
    prompt: parsed.data,
    sourceEnglish: typeof record.sourceEnglish === "string" ? record.sourceEnglish : undefined,
  };
}

export function resolveSourceEnglish(input: {
  prompt: CasePrompt;
  incoming?: string;
  existing?: string;
  existingVersion?: string | null;
}): string {
  if (input.incoming?.trim()) {
    return input.incoming;
  }
  if (input.existingVersion === PARSE_PROMPT_VERSION && input.existing) {
    return input.existing;
  }
  return promptToSourceEnglish(input.prompt);
}

export function resolveSpecPromptVersion(input: {
  incomingSourceEnglish?: string;
  existingVersion?: string | null;
}): string {
  if (input.incomingSourceEnglish?.trim()) {
    return PARSE_PROMPT_VERSION;
  }
  return input.existingVersion ?? "what-when-where.v1";
}
