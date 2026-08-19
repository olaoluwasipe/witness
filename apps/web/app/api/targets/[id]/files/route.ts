import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ensureWorkspace } from "@/lib/bootstrap";
import { listObjectNames, productFilePrefix, putObject, safeFileName } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  await ensureWorkspace();
  const target = await prisma.target.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }
  const prefix = productFilePrefix(id);
  const keys = await listObjectNames(prefix);
  return NextResponse.json({
    files: keys.flatMap((key) => {
      if (!key.startsWith(prefix)) {
        return [];
      }
      const name = key.slice(prefix.length);
      if (!name || name.includes("/")) {
        return [];
      }
      return [{ name, key }];
    }),
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  await ensureWorkspace();
  const target = await prisma.target.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  }
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Choose a file to upload" }, { status: 400 });
  }
  const name = safeFileName(file.name);
  const key = `${productFilePrefix(id)}${name}`;
  const body = Buffer.from(await file.arrayBuffer());
  await putObject(key, body, file.type || "application/octet-stream");
  return NextResponse.json({ name, key });
}
