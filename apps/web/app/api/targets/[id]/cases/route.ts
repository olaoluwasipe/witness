import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  compilePromptToSpec,
  parseCaseIngest,
  parseUploadedCase,
  promptToSourceEnglish,
  type CasePrompt,
} from "@witnessai/schema";
import { ensureWorkspace } from "@/lib/bootstrap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: targetId } = await context.params;
    await ensureWorkspace();
    const target = await prisma.target.findUnique({ where: { id: targetId } });
    if (!target) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const contentType = request.headers.get("content-type") ?? "";
    const prompts = await readPrompts(request, contentType);

    const created = await prisma.$transaction(
      prompts.map((prompt) => {
        const spec = compilePromptToSpec(prompt);
        return prisma.case.create({
          data: {
            workspaceId: target.workspaceId,
            targetId: target.id,
            title: spec.title,
            sourceEnglish: promptToSourceEnglish(prompt),
            prompt,
            spec,
            specPromptVersion: "what-when-where.v1",
            status: "ready",
          },
        });
      }),
    );

    if (created.length === 1) {
      const only = created[0];
      if (!only) {
        throw new Error("Could not save the test case");
      }
      return NextResponse.json({ ...only, count: 1, ids: [only.id] });
    }

    return NextResponse.json({
      count: created.length,
      ids: created.map((item) => item.id),
      created,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not save the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

async function readPrompts(request: Request, contentType: string): Promise<CasePrompt[]> {
  if (contentType.includes("text/csv")) {
    return parseCaseIngest(await request.text());
  }

  const json: unknown = await request.json();
  try {
    return parseCaseIngest(json);
  } catch (ingestError) {
    try {
      return [parseUploadedCase(json)];
    } catch {
      throw ingestError;
    }
  }
}
