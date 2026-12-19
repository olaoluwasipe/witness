import { type CasePrompt } from "@witnessai/schema";

export async function postCases(productId: string, body: unknown) {
  const response = await fetch(`/api/targets/${productId}/cases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as {
    id?: string;
    ids?: string[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error ?? "Could not save cases");
  }
  if (data.ids?.length) {
    return data.ids;
  }
  return data.id ? [data.id] : [];
}

export async function patchCase(
  caseId: string,
  prompt: CasePrompt,
  sourceEnglish?: string,
  options: { englishFromSteps?: boolean } = {},
) {
  const response = await fetch(`/api/cases/${caseId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, sourceEnglish, ...(options.englishFromSteps ? { englishFromSteps: true } : {}) }),
  });
  const data = (await response.json()) as { id?: string; error?: string };
  if (!response.ok) {
    throw new Error(data.error ?? "Could not update case");
  }
  if (!data.id) {
    throw new Error("Case was not updated");
  }
  return data.id;
}
