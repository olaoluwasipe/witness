import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  parseCaseIngest,
  parseUploadedCase,
  type CasePrompt,
} from "@witnessai/schema";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { persistCaseFields } from "@/lib/case-secrets";
import { readCaseWrite } from "@/lib/case-write";
import { revealPromptSecrets, revealSpecSecrets } from "@witnessai/schema/at-rest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: targetId } = await context.params;
    const { target } = await requireTarget(targetId, "member");

    const contentType = request.headers.get("content-type") ?? "";
    const { writes: incoming, skipExisting } = await readCaseWrites(request, contentType);
    let writes = incoming;

    if (skipExisting) {
      const existing = await prisma.case.findMany({
        where: { targetId: target.id },
        select: { title: true },
      });
      const titles = new Set(existing.map((item) => item.title.toLowerCase()));
      writes = writes.filter((write) => !titles.has(write.prompt.what.title.toLowerCase()));
    }

    if (writes.length === 0) {
      return NextResponse.json({ count: 0, ids: [] });
    }

    const created = await prisma.$transaction(
      writes.map((write) => {
        const fields = persistCaseFields(write.prompt, {
          incomingSourceEnglish: write.sourceEnglish,
        });
        return prisma.case.create({
          data: {
            workspaceId: target.workspaceId,
            targetId: target.id,
            ...fields,
          },
        });
      }),
    );

    if (created.length === 1) {
      const only = created[0];
      if (!only) {
        throw new Error("Could not save the test case");
      }
      return NextResponse.json({
        ...only,
        prompt: revealPromptSecrets(only.prompt, true),
        spec: revealSpecSecrets(only.spec, true),
        count: 1,
        ids: [only.id],
      });
    }

    return NextResponse.json({
      count: created.length,
      ids: created.map((item) => item.id),
      created: created.map((item) => ({
        ...item,
        prompt: revealPromptSecrets(item.prompt, true),
        spec: revealSpecSecrets(item.spec, true),
      })),
    });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message =
      error instanceof Error ? error.message : "Could not save the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

async function readCaseWrites(
  request: Request,
  contentType: string,
): Promise<{ writes: Array<{ prompt: CasePrompt; sourceEnglish?: string }>; skipExisting: boolean }> {
  if (contentType.includes("text/csv")) {
    return {
      writes: parseCaseIngest(await request.text()).map((prompt) => ({ prompt })),
      skipExisting: false,
    };
  }

  const json: unknown = await request.json();
  const skipExisting =
    Boolean(json) &&
    typeof json === "object" &&
    !Array.isArray(json) &&
    (json as { skipExisting?: unknown }).skipExisting === true;
  const write = readCaseWrite(json);
  if (write) {
    return { writes: [write], skipExisting };
  }

  try {
    return {
      writes: parseCaseIngest(json).map((prompt) => ({ prompt })),
      skipExisting,
    };
  } catch (ingestError) {
    try {
      return { writes: [{ prompt: parseUploadedCase(json) }], skipExisting };
    } catch {
      throw ingestError;
    }
  }
}
