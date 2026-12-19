import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Revoke a link at once; anyone holding it sees "not available" from then on. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string; shareId: string }> }) {
  try {
    const { id, shareId } = await context.params;
    const { run } = await requireRun(id, "member");
    const revoked = await prisma.runShare.updateMany({
      where: { id: shareId, runId: run.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) {
      return NextResponse.json({ error: "Share link not found" }, { status: 404 });
    }
    return NextResponse.json({ revoked: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not revoke the link" }, { status: 400 });
  }
}
