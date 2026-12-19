import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import {
  parseCaseIngestRecords,
  parseUploadedCase,
  type CasePrompt,
} from "@witnessai/schema";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { persistCaseFields } from "@/lib/case-secrets";
import { deleteProductCaseTree } from "@/lib/delete-cases";
import { readCaseWrite } from "@/lib/case-write";
import { revealPromptSecrets, revealSpecSecrets } from "@witnessai/schema/at-rest";
import {
  caseFacets,
  caseTitlesLike,
  CaseListError,
  listCaseIds,
  listCasePage,
  readCaseListParams,
} from "@/lib/case-list";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CaseWrite = { prompt: CasePrompt; sourceEnglish?: string; externalId?: string };

/**
 * The explorer's case list, searched and filtered on the server.
 * - default: one page of rows (no prompt or English) with recent runs; `cursor` for the next.
 * - `view=facets`: folder counts for the filters, filter options, totals.
 * - `view=ids`: matching ids for a batch (first 500, plus the total).
 * - `view=titles&q=`: titles containing q, for naming a duplicate.
 * Filters: `q`, `persona`, `severity`, `category`; scope: `folder=<name>` or `ungrouped`;
 * `untested=1` keeps cases whose latest run did not pass.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "viewer");
    const searchParams = new URL(request.url).searchParams;
    const params = readCaseListParams(searchParams);
    const view = searchParams.get("view");
    const headers = { "Cache-Control": "no-store" };
    if (view === "facets") {
      return NextResponse.json(await caseFacets(target.id, params.filters), { headers });
    }
    if (view === "ids") {
      return NextResponse.json(
        await listCaseIds({ targetId: target.id, filters: params.filters, folder: params.folder, untested: params.untested }),
        { headers },
      );
    }
    if (view === "titles") {
      return NextResponse.json({ titles: await caseTitlesLike(target.id, params.filters.q) }, { headers });
    }
    if (view) {
      return NextResponse.json({ error: "view must be facets, ids, or titles" }, { status: 400 });
    }
    return NextResponse.json(await listCasePage({ targetId: target.id, ...params }), { headers });
  } catch (error) {
    if (error instanceof CaseListError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load cases" }, { status: 500 });
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: targetId } = await context.params;
    const { target } = await requireTarget(targetId, "member");

    const contentType = request.headers.get("content-type") ?? "";
    const { writes: incoming, skipExisting } = await readCaseWrites(request, contentType);
    let writes = incoming;

    if (skipExisting) {
      const existing = await prisma.case.findMany({
        where: { targetId: target.id },
        select: { title: true, externalId: true },
      });
      const titles = new Set(existing.map((item) => item.title.toLowerCase()));
      const externalIds = new Set(
        existing.map((item) => item.externalId).filter((value): value is string => Boolean(value)),
      );
      writes = writes.filter((write) => {
        if (write.externalId && externalIds.has(write.externalId)) {
          return false;
        }
        return !titles.has(write.prompt.what.title.toLowerCase());
      });
    }

    if (writes.length === 0) {
      return NextResponse.json({ count: 0, ids: [] });
    }

    const saved = await prisma.$transaction(async (tx) => {
      const rows = [];
      for (const write of writes) {
        const fields = persistCaseFields(write.prompt, {
          incomingSourceEnglish: write.sourceEnglish,
        });
        if (write.externalId) {
          const existing = await tx.case.findFirst({
            where: { targetId: target.id, externalId: write.externalId },
          });
          if (existing) {
            rows.push(
              await tx.case.update({
                where: { id: existing.id },
                data: fields,
              }),
            );
            continue;
          }
        }
        rows.push(
          await tx.case.create({
            data: {
              workspaceId: target.workspaceId,
              targetId: target.id,
              externalId: write.externalId,
              ...fields,
            },
          }),
        );
      }
      return rows;
    });

    if (saved.length === 1) {
      const only = saved[0];
      if (!only) {
        throw new Error("Could not save the test case");
      }
      return NextResponse.json({
        ...only,
        prompt: revealPromptSecrets(only.prompt, true),
        spec: revealSpecSecrets(only.spec, true),
        count: 1,
        ids: [only.id],
      });
    }

    return NextResponse.json({
      count: saved.length,
      ids: saved.map((item) => item.id),
      created: saved.map((item) => ({
        ...item,
        prompt: revealPromptSecrets(item.prompt, true),
        spec: revealSpecSecrets(item.spec, true),
      })),
    });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message =
      error instanceof Error ? error.message : "Could not save the test case";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id: targetId } = await context.params;
    const access = await requireTarget(targetId, "member");
    // One call wipes every case, run, and video: signed-in people only, never a (CI) API token.
    if (access.apiTokenId) {
      return NextResponse.json(
        { error: "API tokens can't delete all cases. Do it from the workbench." },
        { status: 403 },
      );
    }
    const deleted = await deleteProductCaseTree(targetId);
    return NextResponse.json({ deleted: true, ...deleted });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    const message =
      error instanceof Error ? error.message : "Could not delete the test cases";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

async function readCaseWrites(
  request: Request,
  contentType: string,
): Promise<{ writes: CaseWrite[]; skipExisting: boolean }> {
  if (contentType.includes("text/csv")) {
    return {
      writes: parseCaseIngestRecords(await request.text()),
      skipExisting: false,
    };
  }

  const json: unknown = await request.json();
  const skipExisting =
    Boolean(json) &&
    typeof json === "object" &&
    !Array.isArray(json) &&
    (json as { skipExisting?: unknown }).skipExisting === true;
  const write = readCaseWrite(json);
  if (write) {
    return { writes: [write], skipExisting };
  }

  try {
    return {
      writes: parseCaseIngestRecords(json),
      skipExisting,
    };
  } catch (ingestError) {
    try {
      return { writes: [{ prompt: parseUploadedCase(json) }], skipExisting };
    } catch {
      throw ingestError;
    }
  }
}
