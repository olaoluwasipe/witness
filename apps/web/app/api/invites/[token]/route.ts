import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireAccess, switchWorkspace } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashInviteToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

async function loadInvite(token: string) {
  const invite = await prisma.invitation.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    include: { workspace: true },
  });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    return null;
  }
  return invite;
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const invite = await loadInvite(token);
  if (!invite) {
    return NextResponse.json({ error: "Invite not found or expired" }, { status: 404 });
  }
  return NextResponse.json({
    workspace: { id: invite.workspace.id, name: invite.workspace.name },
    email: invite.email,
    role: invite.role,
  });
}

export async function POST(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    const { token } = await context.params;
    const invite = await loadInvite(token);
    if (!invite) {
      return NextResponse.json({ error: "Invite not found or expired" }, { status: 404 });
    }
    if (access.user.email.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
      return NextResponse.json(
        { error: `Sign in as ${invite.email} to accept this invite` },
        { status: 403 },
      );
    }

    const existing = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId: access.user.id } },
    });
    if (!existing) {
      await prisma.membership.create({
        data: {
          workspaceId: invite.workspaceId,
          userId: access.user.id,
          role: invite.role,
        },
      });
    }
    await prisma.invitation.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });
    await switchWorkspace(access.user.id, invite.workspaceId);
    return NextResponse.json({ workspace: { id: invite.workspace.id, name: invite.workspace.name } });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not accept invite" }, { status: 400 });
  }
}
