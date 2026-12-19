import { NextResponse } from "next/server";
import { suiteSummaryMarkdown } from "@witnessai/schema";
import { requireSuiteRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { loadSuiteRun, serializeSuiteRun, syncSuiteRunStatus } from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** JSON by default; `?format=markdown` gives a summary ready to post as a pull-request comment. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const { suiteRun: found } = await requireSuiteRun(id, "viewer");
    await syncSuiteRunStatus(found.id).catch(() => undefined);
    const loaded = await loadSuiteRun(found.id);
    if (!loaded) {
      return NextResponse.json({ error: "Suite run not found" }, { status: 404 });
    }
    const serialized = serializeSuiteRun(loaded);
    if (new URL(request.url).searchParams.get("format") === "markdown") {
      return new NextResponse(suiteSummaryMarkdown(serialized, { productId: serialized.targetId }), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return NextResponse.json(serialized, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load suite run" }, { status: 400 });
  }
}
