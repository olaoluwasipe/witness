import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const access = await requireAccess({ minRole: "admin" });
    const deleted = await prisma.apiToken.deleteMany({
      where: { id, workspaceId: access.workspace.id },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ error: "Token not found" }, { status: 404 });
    }
    return NextResponse.json({ id, deleted: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not revoke token" }, { status: 400 });
  }
}
