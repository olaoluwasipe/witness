import {
  casePromptSchema,
  tryParseStructuredEnglish,
  type CasePrompt,
} from "@witnessai/schema";
import { AiConfigError, AiUnavailableError, completeJson, loadPrompt } from "@/lib/ai";

export const PARSE_PROMPT_VERSION = "parse.v1";

export class ParseUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseUnavailableError";
  }
}

export async function parseEnglishToPrompt(english: string): Promise<CasePrompt> {
  const structured = tryParseStructuredEnglish(english);
  if (structured) {
    return structured;
  }

  try {
    const system = await loadPrompt("parse.v1.md");
    const first = await completeJson(system, english);
    const parsed = parseModelPrompt(first);
    if (parsed) {
      return parsed;
    }

    const retry = await completeJson(
      `${system}\n\nThe previous answer was not valid CasePrompt JSON. Return only valid JSON.`,
      english,
    );
    const second = parseModelPrompt(retry);
    if (second) {
      return second;
    }
    throw new Error("Could not turn that English into a What/When/Where case");
  } catch (error) {
    if (error instanceof AiConfigError || error instanceof AiUnavailableError) {
      throw new ParseUnavailableError(error.message);
    }
    throw error;
  }
}

function parseModelPrompt(raw: string): CasePrompt | null {
  try {
    return casePromptSchema.parse(JSON.parse(raw));
  } catch {
    return null;
  }
}
