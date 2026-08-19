import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { casePromptSchema, compilePromptToSpec } from "@witnessai/schema";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import {
  readCaseWrite,
  resolveSourceEnglish,
  resolveSpecPromptVersion,
} from "@/lib/case-write";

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

    const spec = compilePromptToSpec(prompt);
    const updated = await prisma.case.update({
      where: { id },
      data: {
        title: spec.title,
        sourceEnglish: resolveSourceEnglish({
          prompt,
          incoming: write?.sourceEnglish,
          existing: existing.sourceEnglish,
          existingVersion: existing.specPromptVersion,
        }),
        prompt,
        spec,
        specPromptVersion: resolveSpecPromptVersion({
          incomingSourceEnglish: write?.sourceEnglish,
          existingVersion: existing.specPromptVersion,
        }),
        status: "ready",
      },
    });

    return NextResponse.json(updated);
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
    await prisma.case.delete({ where: { id } });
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
