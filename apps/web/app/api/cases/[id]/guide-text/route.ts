import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { prisma, Prisma } from "@witnessai/db";
import { guideSentenceSchema, guideTextSchema } from "@witnessai/schema";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  stepId: z.string().min(1).max(200),
  /** The new sentence, or null to go back to the generated one. */
  text: guideSentenceSchema.nullable(),
});

/** Rewrite one step's guide sentence for every guide of this case (members). */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { testCase } = await requireCase(id, "member");
    const body = bodySchema.parse(await request.json());
    const current = guideTextSchema.safeParse(testCase.guideText ?? {});
    const next: Record<string, string> = { ...(current.success ? current.data : {}) };
    if (body.text === null) {
      delete next[body.stepId];
    } else {
      next[body.stepId] = body.text;
    }
    await prisma.case.update({
      where: { id: testCase.id },
      data: { guideText: Object.keys(next).length > 0 ? (next as Prisma.InputJsonValue) : Prisma.DbNull },
    });
    return NextResponse.json({ guideText: next });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid sentence" }, { status: 400 });
    }
    return accessResponse(error) ?? NextResponse.json({ error: "Could not save the sentence" }, { status: 500 });
  }
}
