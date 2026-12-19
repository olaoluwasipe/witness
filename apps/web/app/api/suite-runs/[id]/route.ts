import { NextResponse } from "next/server";
import { suiteSummaryMarkdown, type SuiteSummaryLinks } from "@witnessai/schema";
import { createRunShare, isShareDays } from "@/lib/run-share";
import { requireSuiteRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { loadBatchProgress, loadSuiteRun, serializeSuiteRun, syncSuiteRunStatus } from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * JSON by default; `?view=progress` is the compact per-case status list a workbench batch polls; `?format=markdown` gives a summary ready to post as a pull-request comment.
 * `&share=1|7|30` (members) also creates read-only links for failed and flaky runs, so the comment
 * can link each video and show a screenshot that stays loadable for that many days.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const params = new URL(request.url).searchParams;
    const shareDays = params.has("share") ? Number(params.get("share")) : null;
    if (shareDays !== null && !isShareDays(shareDays)) {
      return NextResponse.json({ error: "share must be 1, 7, or 30 (days)" }, { status: 400 });
    }
    const access = await requireSuiteRun(id, shareDays ? "member" : "viewer");
    const found = access.suiteRun;
    // `?view=progress`: per-case run ids and statuses only, for the workbench to poll a batch.
    if (params.get("view") === "progress") {
      return NextResponse.json(await loadBatchProgress(found.id), { headers: { "Cache-Control": "no-store" } });
    }
    await syncSuiteRunStatus(found.id).catch(() => undefined);
    const loaded = await loadSuiteRun(found.id);
    if (!loaded) {
      return NextResponse.json({ error: "Suite run not found" }, { status: 404 });
    }
    const serialized = serializeSuiteRun(loaded);
    if (params.get("format") === "markdown") {
      const links: SuiteSummaryLinks = {};
      if (shareDays && isShareDays(shareDays)) {
        const statusByRun = new Map(loaded.runs.map((run) => [run.id, run.status]));
        // `thumbnails=all`: a link and screenshot for every case, not only failed and flaky ones.
        const everyCase = params.get("thumbnails") === "all" ? serialized.cases.map((item) => item.runId) : [];
        const runIds = [
          ...serialized.failures.map((item) => item.runId),
          ...serialized.flaky.map((item) => item.runId),
          ...everyCase,
        ];
        for (const runId of new Set(runIds)) {
          const share = await createRunShare({
            runId,
            runStatus: statusByRun.get(runId) ?? "",
            userId: access.user.id,
            days: shareDays,
          }).catch(() => null);
          if (share) {
            links[runId] = { url: share.url, thumbnailUrl: share.url.replace("/share/", "/api/share/") + "/thumbnail" };
          }
        }
      }
      return new NextResponse(suiteSummaryMarkdown(serialized, { productId: serialized.targetId, links }), {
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
