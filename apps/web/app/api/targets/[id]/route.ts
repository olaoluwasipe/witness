import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  catalogStorageKeys,
  mergeLoginCatalog,
  mergeViewportCatalog,
  parseViewportCatalog,
  redactLoginCatalog,
} from "@witnessai/schema";
import { revealPromptSecrets, revealSpecSecrets, sealLoginCatalog } from "@witnessai/schema/at-rest";
import { z, ZodError } from "zod";
import { AccessError, capabilities, requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { deleteProductTree } from "@/lib/delete-cases";
import { deleteObject } from "@/lib/s3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchTargetSchema = z.object({
  name: z.string().min(1).optional(),
  baseUrl: z.string().url().optional(),
  loginRecipe: z.unknown().optional(),
  showCursor: z.boolean().optional(),
  viewport: z.unknown().optional(),
  folderOrder: z.array(z.string().trim().min(1).max(200)).max(500).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const access = await requireTarget(id, "viewer");
    const target = await prisma.target.findUnique({
      where: { id: access.target.id },
      include: {
        cases: {
          orderBy: { createdAt: "asc" },
          // The explorer and case form use the prompt; the compiled spec is the worker's copy.
          select: {
            id: true,
            title: true,
            status: true,
            externalId: true,
            prompt: true,
            sourceEnglish: true,
            createdAt: true,
            updatedAt: true,
            runs: {
              orderBy: { createdAt: "desc" },
              take: 8,
              select: { id: true, status: true, createdAt: true, attempt: true, retryOfId: true },
            },
          },
        },
      },
    });
    if (!target) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }
    return NextResponse.json(serializeTarget(target, access.role));
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load product" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const access = await requireTarget(id, "member");
    const existing = access.target;
    const body = patchTargetSchema.parse(await request.json());

    // Dragging a folder saves only its order; answer small instead of re-sending every case.
    if (body.folderOrder && Object.keys(body).length === 1) {
      const saved = await prisma.target.update({
        where: { id },
        data: { folderOrder: dedupeFolderNames(body.folderOrder) },
        select: { folderOrder: true },
      });
      return NextResponse.json(saved);
    }
    if ((body.name || body.baseUrl) && !capabilities(access.role).canManage) {
      throw new AccessError(403, "You do not have permission to do that");
    }
    const data: {
      name?: string;
      baseUrl?: string;
      loginRecipe?: ReturnType<typeof mergeLoginCatalog>;
      showCursor?: boolean;
      viewport?: ReturnType<typeof mergeViewportCatalog>;
      folderOrder?: string[];
    } = {};

    if (body.name) {
      data.name = body.name;
    }
    if (body.baseUrl) {
      data.baseUrl = body.baseUrl;
    }
    if (body.loginRecipe !== undefined) {
      const previousKeys = catalogStorageKeys(existing.loginRecipe);
      const next = sealLoginCatalog(mergeLoginCatalog(existing.loginRecipe, body.loginRecipe));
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
    if (body.viewport !== undefined) {
      data.viewport = mergeViewportCatalog(existing.viewport, body.viewport);
    }
    if (body.folderOrder) {
      data.folderOrder = dedupeFolderNames(body.folderOrder);
    }

    const target = await prisma.target.update({
      where: { id },
      data,
      include: {
        cases: {
          orderBy: { createdAt: "asc" },
          // The explorer and case form use the prompt; the compiled spec is the worker's copy.
          select: {
            id: true,
            title: true,
            status: true,
            externalId: true,
            prompt: true,
            sourceEnglish: true,
            createdAt: true,
            updatedAt: true,
            runs: {
              orderBy: { createdAt: "desc" },
              take: 8,
              select: { id: true, status: true, createdAt: true, attempt: true, retryOfId: true },
            },
          },
        },
      },
    });

    return NextResponse.json(serializeTarget(target, access.role));
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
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

function serializeTarget<
  T extends {
    loginRecipe: unknown;
    viewport?: unknown;
    cases?: Array<{ prompt: unknown; spec?: unknown }>;
  },
>(target: T, role: import("@/lib/auth").Role) {
  const caps = capabilities(role);
  return {
    ...target,
    loginRecipe: caps.canEdit ? redactLoginCatalog(target.loginRecipe) : null,
    viewport: parseViewportCatalog(target.viewport),
    cases: target.cases?.map((testCase) => ({
      ...testCase,
      prompt: revealPromptSecrets(testCase.prompt, caps.canEdit),
      ...("spec" in testCase ? { spec: revealSpecSecrets(testCase.spec, caps.canEdit) } : {}),
    })),
    ...caps,
  };
}

/** Admins and owners only: removes the product, its cases, runs, videos, saved logins, and files. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "admin");
    const removed = await deleteProductTree(target);
    return NextResponse.json({ deleted: true, ...removed });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message = error instanceof Error ? error.message : "Could not delete the product";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

/** Folder names match case-insensitively in the explorer; keep the first spelling of each. */
function dedupeFolderNames(names: string[]) {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
