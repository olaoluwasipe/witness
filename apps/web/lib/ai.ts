import { readFile } from "node:fs/promises";
import { join } from "node:path";

export class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigError";
  }
}

/** The provider is down, slow, or rate limiting: worth retrying later, unlike a bad request. */
export class AiUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

const DEFAULT_TIMEOUT_MS = 30_000;

function aiTimeoutMs() {
  const parsed = Number.parseInt(process.env.AI_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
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

  const timeoutMs = aiTimeoutMs();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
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
      // A stalled provider must not hold a paste or a CI suite run open indefinitely.
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AiUnavailableError(`The language model did not answer within ${timeoutMs / 1000}s`);
    }
    throw new AiUnavailableError("Could not reach the language model");
  }

  // Gateways return HTML or plain text on 5xx; don't let that surface as a JSON syntax error.
  const body = await response.text();
  let payload: {
    error?: { message?: string } | string;
    choices?: Array<{ message?: { content?: string } }>;
  } = {};
  try {
    payload = JSON.parse(body) as typeof payload;
  } catch {
    payload = {};
  }
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : payload.error?.message;
    const fallback = `The language model returned HTTP ${response.status}`;
    if (response.status === 429 || response.status >= 500) {
      throw new AiUnavailableError(message ?? fallback);
    }
    throw new Error(message ?? fallback);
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
