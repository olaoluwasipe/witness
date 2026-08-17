import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  casePromptSchema,
  compilePromptToSpec,
  promptToSourceEnglish,
} from "@witnessai/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const existing = await prisma.case.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }

    const parsed = casePromptSchema.safeParse(await request.json());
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
        sourceEnglish: promptToSourceEnglish(prompt),
        prompt,
        spec,
        specPromptVersion: "what-when-where.v1",
        status: "ready",
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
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
    const existing = await prisma.case.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }
    await prisma.case.delete({ where: { id } });
    return NextResponse.json({ id, deleted: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not delete the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
