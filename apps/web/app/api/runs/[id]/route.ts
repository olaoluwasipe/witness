import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { publicObjectUrl } from "@/lib/s3";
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

    const artifacts = run.artifacts.map((artifact) => ({
      ...artifact,
      url: publicObjectUrl(artifact.s3Key),
    }));

    return NextResponse.json(
      {
        ...run,
        artifacts,
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load run" }, { status: 400 });
  }
}
