import { NextResponse } from "next/server";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { deleteObject, productFilePrefix, safeFileName } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; name: string }> },
) {
  try {
    const { id, name } = await context.params;
    await requireTarget(id, "member");
    const safe = safeFileName(decodeURIComponent(name));
    await deleteObject(`${productFilePrefix(id)}${safe}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not delete file" }, { status: 400 });
  }
}
