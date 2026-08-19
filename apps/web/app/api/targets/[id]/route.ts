import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  catalogStorageKeys,
  mergeLoginCatalog,
  redactLoginCatalog,
} from "@witnessai/schema";
import { z, ZodError } from "zod";
import { ensureWorkspace } from "@/lib/bootstrap";
import { deleteObject } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchTargetSchema = z.object({
  name: z.string().min(1).optional(),
  baseUrl: z.string().url().optional(),
  loginRecipe: z.unknown().optional(),
  showCursor: z.boolean().optional(),
});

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
  return NextResponse.json(serializeTarget(target));
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await ensureWorkspace();
    const { id } = await context.params;
    const existing = await prisma.target.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const body = patchTargetSchema.parse(await request.json());
    const data: {
      name?: string;
      baseUrl?: string;
      loginRecipe?: ReturnType<typeof mergeLoginCatalog>;
      showCursor?: boolean;
    } = {};

    if (body.name) {
      data.name = body.name;
    }
    if (body.baseUrl) {
      data.baseUrl = body.baseUrl;
    }
    if (body.loginRecipe !== undefined) {
      const previousKeys = catalogStorageKeys(existing.loginRecipe);
      const next = mergeLoginCatalog(existing.loginRecipe, body.loginRecipe);
      data.loginRecipe = next;
      const nextKeys = new Set(catalogStorageKeys(next));
      for (const key of previousKeys) {
        if (!nextKeys.has(key)) {
          await deleteObject(key).catch(() => undefined);
        }
      }
    }
    if (body.showCursor !== undefined) {
      data.showCursor = body.showCursor;
    }

    const target = await prisma.target.update({
      where: { id },
      data,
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

    return NextResponse.json(serializeTarget(target));
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? "Invalid product update" },
        { status: 400 },
      );
    }
    const message = error instanceof Error ? error.message : "Could not update product";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function serializeTarget<T extends { loginRecipe: unknown }>(target: T) {
  return {
    ...target,
    loginRecipe: redactLoginCatalog(target.loginRecipe),
  };
}
