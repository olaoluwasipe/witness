import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { casePromptSchema } from "@witnessai/schema";
import { capabilities, requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { persistCaseFields } from "@/lib/case-secrets";
import { readCaseWrite } from "@/lib/case-write";
import { deleteCaseTree } from "@/lib/delete-cases";
import { revealPromptSecrets, revealSpecSecrets } from "@witnessai/schema/at-rest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One case for the editor: its prompt and English (secrets shown to editors only), no spec. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { testCase, role } = await requireCase(id, "viewer");
    const { canEdit } = capabilities(role);
    return NextResponse.json(
      {
        id: testCase.id,
        targetId: testCase.targetId,
        title: testCase.title,
        status: testCase.status,
        externalId: testCase.externalId,
        folder: testCase.folder,
        prompt: revealPromptSecrets(testCase.prompt, canEdit),
        sourceEnglish: testCase.sourceEnglish,
        createdAt: testCase.createdAt,
        updatedAt: testCase.updatedAt,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load the case" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { testCase: existing } = await requireCase(id, "member");

    const body: unknown = await request.json();
    const write = readCaseWrite(body);
    const parsed = write ? { success: true as const, data: write.prompt } : casePromptSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid case" },
        { status: 400 },
      );
    }
    const prompt = parsed.data;
    // `englishFromSteps` (re-recording): the steps changed, so pasted English would be stale.
    const fromSteps =
      typeof body === "object" && body !== null && (body as { englishFromSteps?: unknown }).englishFromSteps === true;
    const fields = persistCaseFields(prompt, {
      incomingSourceEnglish: write?.sourceEnglish,
      existingSourceEnglish: fromSteps ? undefined : existing.sourceEnglish,
      existingVersion: fromSteps ? null : existing.specPromptVersion,
    });

    const updated = await prisma.case.update({
      where: { id },
      data: fields,
    });

    return NextResponse.json({
      ...updated,
      prompt: revealPromptSecrets(updated.prompt, true),
      spec: revealSpecSecrets(updated.spec, true),
    });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message =
      error instanceof Error ? error.message : "Could not update the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    await requireCase(id, "member");
    await deleteCaseTree(id);
    return NextResponse.json({ id, deleted: true });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message =
      error instanceof Error ? error.message : "Could not delete the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
