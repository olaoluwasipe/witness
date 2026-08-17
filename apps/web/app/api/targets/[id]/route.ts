import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ensureWorkspace } from "@/lib/bootstrap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await ensureWorkspace();
  const { id } = await context.params;
  const target = await prisma.target.findUnique({
    where: { id },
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
  if (!target) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }
  return NextResponse.json(target);
}
