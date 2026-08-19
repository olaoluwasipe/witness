import { prisma } from "@witnessai/db";
import {
  compilePromptToSpec,
  promptToSourceEnglish,
  type CasePrompt,
} from "@witnessai/schema";

export const HELLO_PROMPT: CasePrompt = {
  version: "1",
  where: { route: "/fixtures/hello.html" },
  when: {
    persona: "anonymous visitor",
    fixtures: [],
  },
  what: {
    title: "hello",
    steps: [
      { intent: "navigate", route: "/fixtures/hello.html" },
      { intent: "click", target: "Say hello" },
    ],
    expects: [
      { kind: "visible_text", texts: ["Hello from WitnessAI"] },
      { kind: "no_js_errors" },
    ],
  },
};

export async function ensureWorkspace() {
  let workspace = await prisma.workspace.findFirst({
    orderBy: { createdAt: "asc" },
  });
  if (!workspace) {
    workspace = await prisma.workspace.create({ data: { name: "Local" } });
  }

  const webUrl = process.env.WEB_URL ?? "http://localhost:3201";
  let helloTarget = await prisma.target.findFirst({
    where: { workspaceId: workspace.id, name: "Hello fixture" },
  });
  if (!helloTarget) {
    helloTarget = await prisma.target.create({
      data: {
        workspaceId: workspace.id,
        name: "Hello fixture",
        baseUrl: webUrl,
      },
    });
  } else if (
    /^https?:\/\/localhost:(3000|3001)\/?$/i.test(helloTarget.baseUrl) &&
    helloTarget.baseUrl !== webUrl
  ) {
    helloTarget = await prisma.target.update({
      where: { id: helloTarget.id },
      data: { baseUrl: webUrl },
    });
  }

  const helloCase = await prisma.case.findFirst({
    where: { targetId: helloTarget.id, title: "hello" },
  });
  if (!helloCase) {
    const spec = compilePromptToSpec(HELLO_PROMPT);
    await prisma.case.create({
      data: {
        workspaceId: workspace.id,
        targetId: helloTarget.id,
        title: spec.title,
        sourceEnglish: promptToSourceEnglish(HELLO_PROMPT),
        prompt: HELLO_PROMPT,
        spec,
        specPromptVersion: "what-when-where.v1",
        status: "ready",
      },
    });
  }

  return workspace;
}

export function canExecuteHello(route: string | undefined, title: string) {
  return title === "hello" || route === "/fixtures/hello.html";
}
