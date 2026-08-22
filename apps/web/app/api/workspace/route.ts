import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import {
  AccessError,
  createWorkspaceFor,
  deleteCurrentWorkspace,
  listUserWorkspaces,
  requireAccess,
  switchWorkspace,
} from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().min(1, "Workspace name is required"),
});

const switchSchema = z.object({
  id: z.string().min(1),
});

export async function GET() {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    if (access.apiTokenId) {
      return NextResponse.json({
        workspace: { id: access.workspace.id, name: access.workspace.name, role: access.role },
        workspaces: [{ id: access.workspace.id, name: access.workspace.name, role: access.role }],
      });
    }
    const workspaces = await listUserWorkspaces(access.user.id);
    return NextResponse.json({
      workspace: { id: access.workspace.id, name: access.workspace.name, role: access.role },
      workspaces,
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load workspace" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    if (access.apiTokenId) {
      throw new AccessError(403, "API tokens are bound to one workspace");
    }
    const body = createSchema.parse(await request.json());
    const workspace = await createWorkspaceFor(access.user.id, body.name);
    return NextResponse.json({
      workspace: { id: workspace.id, name: workspace.name, role: "owner" },
    });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Workspace name is required" }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create workspace" }, { status: 400 });
  }
}

export async function PUT(request: Request) {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    if (access.apiTokenId) {
      throw new AccessError(403, "API tokens are bound to one workspace");
    }
    const body = switchSchema.parse(await request.json());
    const workspace = await switchWorkspace(access.user.id, body.id);
    return NextResponse.json({ workspace: { id: workspace.id, name: workspace.name } });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Choose a workspace" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not switch workspace" }, { status: 400 });
  }
}

export async function DELETE() {
  try {
    const access = await requireAccess({ minRole: "owner" });
    const next = await deleteCurrentWorkspace(access.user.id, access.workspace.id);
    return NextResponse.json({
      deleted: true,
      workspace: next ? { id: next.id, name: next.name, role: next.role } : null,
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not delete workspace" }, { status: 400 });
  }
}
