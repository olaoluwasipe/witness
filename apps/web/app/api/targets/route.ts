import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { capabilities, requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createTargetSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.string().url(),
});

export async function GET() {
  try {
    const access = await requireAccess({ minRole: "viewer" });
    const targets = await prisma.target.findMany({
      where: { workspaceId: access.workspace.id },
      orderBy: { updatedAt: "desc" },
      include: { _count: { select: { cases: true } } },
    });
    const caps = capabilities(access.role);
    return NextResponse.json({
      workspace: { id: access.workspace.id, name: access.workspace.name, ...caps },
      targets: targets.map((target) => ({
        id: target.id,
        name: target.name,
        baseUrl: target.baseUrl,
        caseCount: target._count.cases,
        updatedAt: target.updatedAt,
      })),
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load products" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const body = createTargetSchema.parse(await request.json());
    const target = await prisma.target.create({
      data: {
        workspaceId: access.workspace.id,
        name: body.name,
        baseUrl: body.baseUrl,
      },
    });
    return NextResponse.json(target);
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Name and a valid base URL are required" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not create product" }, { status: 500 });
  }
}
