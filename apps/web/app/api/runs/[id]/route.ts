import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { presignGet } from "@/lib/s3";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { run: found } = await requireRun(id, "viewer");
    const run = await prisma.run.findUnique({
      where: { id: found.id },
      include: {
        steps: { orderBy: { index: "asc" } },
        artifacts: true,
      },
    });
    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    const artifacts = await Promise.all(
      run.artifacts.map(async (artifact) => ({
        ...artifact,
        url: await presignGet(artifact.s3Key),
      })),
    );
    const { trace: _trace, specSnapshot: _specSnapshot, ...rest } = run;

    return NextResponse.json(
      {
        ...rest,
        artifacts,
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message = error instanceof Error ? error.message : "Could not load run";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
