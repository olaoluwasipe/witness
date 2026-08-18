import { readFile } from "node:fs/promises";
import { join } from "node:path";

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

export async function completeJson(system: string, user: string): Promise<string> {
  const baseUrl = (process.env.AI_BASE_URL ?? "https://integrate.api.nvidia.com/v1").replace(
    /\/$/,
    "",
  );
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL;
  if (!apiKey || !model) {
    throw new AiConfigError("AI_API_KEY and AI_MODEL are required to parse free-form English");
  }

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  const payload = (await response.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (!response.ok) {
    throw new Error(payload.error?.message ?? "The language model could not parse this case");
  }

  const content = payload.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("The language model returned an empty response");
  }
  return stripJsonFence(content);
}

export async function loadPrompt(name: string) {
  const candidates = [
    join(process.cwd(), "packages/prompts", name),
    join(process.cwd(), "../../packages/prompts", name),
    join(process.cwd(), "../packages/prompts", name),
  ];
  for (const path of candidates) {
    try {
      return await readFile(path, "utf8");
    } catch {
      /* try the next location */
    }
  }
  throw new Error(`Could not load prompt ${name}`);
}

function stripJsonFence(text: string) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced?.[1] ?? text).trim();
}
