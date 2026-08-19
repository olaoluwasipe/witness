import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    const members = await prisma.membership.findMany({
      where: { workspaceId: access.workspace.id },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    });
    const invites = await prisma.invitation.findMany({
      where: { workspaceId: access.workspace.id, acceptedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({
      role: access.role,
      members: members.map((row) => ({
        userId: row.userId,
        email: row.user.email,
        name: row.user.name,
        role: row.role,
      })),
      invites: invites.map((row) => ({
        id: row.id,
        email: row.email,
        role: row.role,
        expiresAt: row.expiresAt,
      })),
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load members" }, { status: 400 });
  }
}
