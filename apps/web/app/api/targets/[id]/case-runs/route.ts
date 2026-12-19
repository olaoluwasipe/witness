import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Same cap as a batch run; a refresh after a run only names the cases it touched. */
const MAX_IDS = 100;
const CASE_RUN_HISTORY = 8;

/**
 * Recent run summaries per case, without prompts or specs. The workbench calls this after a
 * run starts or finishes instead of reloading the whole product.
 * `?ids=a,b,c` limits it to those cases; without ids every case on the product is returned.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "viewer");
    const ids = [
      ...new Set(
        (new URL(request.url).searchParams.get("ids") ?? "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    if (ids.length > MAX_IDS) {
      return NextResponse.json({ error: `At most ${MAX_IDS} cases` }, { status: 400 });
    }
    const cases = await prisma.case.findMany({
      where: { targetId: target.id, ...(ids.length > 0 ? { id: { in: ids } } : {}) },
      select: {
        id: true,
        runs: {
          orderBy: { createdAt: "desc" },
          take: CASE_RUN_HISTORY,
          select: { id: true, status: true, createdAt: true, attempt: true, retryOfId: true },
        },
      },
    });
    return NextResponse.json({ cases }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load runs" }, { status: 500 });
  }
}
