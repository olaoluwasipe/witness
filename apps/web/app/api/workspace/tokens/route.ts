import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { mintApiToken } from "@/lib/api-token";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({
  name: z.string().trim().min(1, "Name the token").max(80),
});

function serializeToken(token: {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    lastUsedAt: token.lastUsedAt,
    createdAt: token.createdAt,
  };
}

export async function GET() {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const tokens = await prisma.apiToken.findMany({
      where: { workspaceId: access.workspace.id },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ tokens: tokens.map(serializeToken) });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load tokens" }, { status: 400 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const body = createSchema.parse(await request.json());
    const minted = mintApiToken();
    const token = await prisma.apiToken.create({
      data: {
        workspaceId: access.workspace.id,
        createdById: access.user.id,
        name: body.name,
        tokenHash: minted.tokenHash,
        prefix: minted.prefix,
      },
    });
    return NextResponse.json({
      ...serializeToken(token),
      token: minted.token,
    });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Name the token" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not create token" }, { status: 400 });
  }
}
