import { NextResponse } from "next/server";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { listObjectNames, productFilePrefix, putObject, safeFileName } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    await requireTarget(id, "viewer");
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
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not list files" }, { status: 400 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    await requireTarget(id, "member");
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
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not upload file" }, { status: 400 });
  }
}
