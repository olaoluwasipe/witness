import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ensureWorkspace } from "@/lib/bootstrap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const workspace = await ensureWorkspace();
  const targets = await prisma.target.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "asc" },
    include: {
      cases: {
        orderBy: { createdAt: "asc" },
        include: {
          runs: {
            orderBy: { createdAt: "desc" },
            take: 8,
            select: { id: true, status: true, createdAt: true },
          },
        },
      },
    },
  });

  return NextResponse.json({
    workspace: { id: workspace.id, name: workspace.name },
    targets,
  });
}
