import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { casePromptSchema } from "@witnessai/schema";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { persistCaseFields } from "@/lib/case-secrets";
import { readCaseWrite } from "@/lib/case-write";
import { deleteCaseTree } from "@/lib/delete-cases";
import { revealPromptSecrets, revealSpecSecrets } from "@witnessai/schema/at-rest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const fields = persistCaseFields(prompt, {
      incomingSourceEnglish: write?.sourceEnglish,
      existingSourceEnglish: existing.sourceEnglish,
      existingVersion: existing.specPromptVersion,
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
