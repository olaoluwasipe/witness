import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { ensureWorkspace } from "@/lib/bootstrap";
import { PARSE_PROMPT_VERSION, ParseUnavailableError, parseEnglishToPrompt } from "@/lib/parse-case";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const parseBodySchema = z.object({
  english: z.string().min(1, "Paste an English test case"),
});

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

    const { english } = parseBodySchema.parse(await request.json());
    const prompt = await parseEnglishToPrompt(english);
    return NextResponse.json({
      prompt,
      sourceEnglish: english,
      specPromptVersion: PARSE_PROMPT_VERSION,
    });
  } catch (error) {
    if (error instanceof ParseUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Paste an English test case" },
        { status: 400 },
      );
    }
    const message =
      error instanceof Error ? error.message : "Could not turn that English into a case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
