import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { casePromptSchema, retargetPromptStep } from "@witnessai/schema";
import { revealPromptSecrets } from "@witnessai/schema/at-rest";
import { z, ZodError } from "zod";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { persistCaseFields } from "@/lib/case-secrets";
import { PARSE_PROMPT_VERSION } from "@/lib/parse-case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  /** The run step's case step id (Step.intent). */
  stepId: z.string().min(1).max(100),
  from: z.string().min(1).max(500),
  to: z.string().trim().min(1).max(500),
});

/**
 * Apply a "Did you mean…" suggestion: point one step at new target text. Pasted English keeps
 * its wording, with the old text swapped for the new where it appears.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { testCase } = await requireCase(id, "member");
    const body = bodySchema.parse(await request.json());

    const prompt = casePromptSchema.parse(revealPromptSecrets(testCase.prompt, true));
    const next = retargetPromptStep(prompt, body.stepId, body.from, body.to);
    if (!next) {
      return NextResponse.json(
        { error: "That step has changed since the run. Open the case to edit it." },
        { status: 409 },
      );
    }
    const pasted = testCase.specPromptVersion === PARSE_PROMPT_VERSION && testCase.sourceEnglish;
    const fields = persistCaseFields(next, {
      incomingSourceEnglish:
        pasted && testCase.sourceEnglish.includes(body.from)
          ? testCase.sourceEnglish.split(body.from).join(body.to)
          : undefined,
      existingSourceEnglish: testCase.sourceEnglish,
      existingVersion: testCase.specPromptVersion,
    });
    const updated = await prisma.case.update({
      where: { id: testCase.id },
      data: fields,
      select: { id: true, title: true },
    });
    return NextResponse.json({ ...updated, stepId: body.stepId, target: body.to });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid fix" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not update the step" }, { status: 400 });
  }
}
