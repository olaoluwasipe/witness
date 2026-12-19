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
  /** Days until the token stops working; null never expires. */
  expiresInDays: z.union([z.literal(30), z.literal(90), z.literal(365), z.null()]).default(90),
});

/** Write requests shown per token on Members. */
const RECENT_EVENTS = 10;

const revokeSchema = z.object({
  id: z.string().min(1),
});

function serializeToken(token: {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  events?: Array<{ method: string; path: string; createdAt: Date }>;
}) {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    lastUsedAt: token.lastUsedAt,
    expiresAt: token.expiresAt,
    createdAt: token.createdAt,
    recentWrites: (token.events ?? []).map((event) => ({ method: event.method, path: event.path, at: event.createdAt })),
  };
}

export async function GET() {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const tokens = await prisma.apiToken.findMany({
      where: { workspaceId: access.workspace.id },
      orderBy: { createdAt: "desc" },
      include: {
        events: { orderBy: { createdAt: "desc" }, take: RECENT_EVENTS, select: { method: true, path: true, createdAt: true } },
      },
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
        expiresAt: body.expiresInDays === null ? null : new Date(Date.now() + body.expiresInDays * 24 * 60 * 60_000),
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

export async function DELETE(request: Request) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const body = revokeSchema.parse(await request.json());
    const deleted = await prisma.apiToken.deleteMany({
      where: { id: body.id, workspaceId: access.workspace.id },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ error: "Token not found" }, { status: 404 });
    }
    return NextResponse.json({ id: body.id, deleted: true });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Choose a token" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not revoke token" }, { status: 400 });
  }
}
