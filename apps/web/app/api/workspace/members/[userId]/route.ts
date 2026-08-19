import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { AccessError, isRole, requireAccess, type Role } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSchema = z.object({
  role: z.enum(["viewer", "member", "admin", "owner"]),
});

export async function PATCH(request: Request, context: { params: Promise<{ userId: string }> }) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const { userId } = await context.params;
    const body = patchSchema.parse(await request.json());
    const nextRole = body.role as Role;

    const membership = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: access.workspace.id, userId } },
    });
    if (!membership || !isRole(membership.role)) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }

    if (nextRole === "owner" && access.role !== "owner") {
      throw new AccessError(403, "Only the owner can grant ownership");
    }
    if (membership.role === "owner" && access.role !== "owner") {
      throw new AccessError(403, "Only the owner can change an owner");
    }
    if (membership.role === "owner" && nextRole !== "owner") {
      const owners = await prisma.membership.count({
        where: { workspaceId: access.workspace.id, role: "owner" },
      });
      if (owners <= 1) {
        return NextResponse.json({ error: "The last owner cannot be demoted" }, { status: 400 });
      }
    }

    const updated = await prisma.membership.update({
      where: { id: membership.id },
      data: { role: nextRole },
    });
    return NextResponse.json({ userId: updated.userId, role: updated.role });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Choose a role" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not update member" }, { status: 400 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ userId: string }> }) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const { userId } = await context.params;
    const membership = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: access.workspace.id, userId } },
    });
    if (!membership) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (membership.role === "owner") {
      const owners = await prisma.membership.count({
        where: { workspaceId: access.workspace.id, role: "owner" },
      });
      if (owners <= 1) {
        return NextResponse.json({ error: "The last owner cannot leave" }, { status: 400 });
      }
      if (access.role !== "owner") {
        return NextResponse.json({ error: "Only the owner can remove an owner" }, { status: 403 });
      }
    }
    await prisma.membership.delete({ where: { id: membership.id } });
    return NextResponse.json({ removed: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not remove member" }, { status: 400 });
  }
}
