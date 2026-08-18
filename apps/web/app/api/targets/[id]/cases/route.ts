import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  compilePromptToSpec,
  parseCaseIngest,
  parseUploadedCase,
  type CasePrompt,
} from "@witnessai/schema";
import { ensureWorkspace } from "@/lib/bootstrap";
import {
  readCaseWrite,
  resolveSourceEnglish,
  resolveSpecPromptVersion,
} from "@/lib/case-write";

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
    const writes = await readCaseWrites(request, contentType);

    const created = await prisma.$transaction(
      writes.map((write) => {
        const spec = compilePromptToSpec(write.prompt);
        return prisma.case.create({
          data: {
            workspaceId: target.workspaceId,
            targetId: target.id,
            title: spec.title,
            sourceEnglish: resolveSourceEnglish({
              prompt: write.prompt,
              incoming: write.sourceEnglish,
            }),
            prompt: write.prompt,
            spec,
            specPromptVersion: resolveSpecPromptVersion({
              incomingSourceEnglish: write.sourceEnglish,
            }),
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

async function readCaseWrites(
  request: Request,
  contentType: string,
): Promise<Array<{ prompt: CasePrompt; sourceEnglish?: string }>> {
  if (contentType.includes("text/csv")) {
    return parseCaseIngest(await request.text()).map((prompt) => ({ prompt }));
  }

  const json: unknown = await request.json();
  const write = readCaseWrite(json);
  if (write) {
    return [write];
  }

  try {
    return parseCaseIngest(json).map((prompt) => ({ prompt }));
  } catch (ingestError) {
    try {
      return [{ prompt: parseUploadedCase(json) }];
    } catch {
      throw ingestError;
    }
  }
}
