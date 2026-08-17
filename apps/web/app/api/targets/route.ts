import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { ensureWorkspace } from "@/lib/bootstrap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createTargetSchema = z.object({
  name: z.string().min(1),
  baseUrl: z.string().url(),
});

export async function GET() {
  const workspace = await ensureWorkspace();
  const targets = await prisma.target.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { updatedAt: "desc" },
    include: { _count: { select: { cases: true } } },
  });
  return NextResponse.json({
    targets: targets.map((target) => ({
      id: target.id,
      name: target.name,
      baseUrl: target.baseUrl,
      caseCount: target._count.cases,
      updatedAt: target.updatedAt,
    })),
  });
}

export async function POST(request: Request) {
  try {
    const workspace = await ensureWorkspace();
    const body = createTargetSchema.parse(await request.json());
    const target = await prisma.target.create({
      data: {
        workspaceId: workspace.id,
        name: body.name,
        baseUrl: body.baseUrl,
      },
    });
    return NextResponse.json(target);
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Name and a valid base URL are required" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not create product" }, { status: 500 });
  }
}
