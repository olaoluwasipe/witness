import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ensureWorkspace } from "@/lib/bootstrap";
import { deleteObject, productFilePrefix, safeFileName } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; name: string }> },
) {
  const { id, name } = await context.params;
  await ensureWorkspace();
  const target = await prisma.target.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }
  const safe = safeFileName(decodeURIComponent(name));
  await deleteObject(`${productFilePrefix(id)}${safe}`);
  return NextResponse.json({ ok: true });
}
