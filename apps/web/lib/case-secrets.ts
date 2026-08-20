import { compilePromptToSpec, type CasePrompt } from "@witnessai/schema";
import {
  scrubSecretPlaintext,
  sealPromptSecrets,
  sealSpecSecrets,
} from "@witnessai/schema/at-rest";
import { resolveSourceEnglish, resolveSpecPromptVersion } from "@/lib/case-write";

export function persistCaseFields(
  prompt: CasePrompt,
  options: {
    incomingSourceEnglish?: string;
    existingSourceEnglish?: string;
    existingVersion?: string | null;
  } = {},
) {
  const spec = compilePromptToSpec(prompt);
  const sourceEnglish = scrubSecretPlaintext(
    resolveSourceEnglish({
      prompt,
      incoming: options.incomingSourceEnglish,
      existing: options.existingSourceEnglish,
      existingVersion: options.existingVersion,
    }),
    prompt,
  );
  return {
    title: spec.title,
    sourceEnglish,
    prompt: sealPromptSecrets(prompt),
    spec: sealSpecSecrets(spec),
    specPromptVersion: resolveSpecPromptVersion({
      incomingSourceEnglish: options.incomingSourceEnglish,
      existingVersion: options.existingVersion,
    }),
    status: "ready" as const,
  };
}
