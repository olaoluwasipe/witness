import { NextResponse } from "next/server";
import { guideMarkdown, guideSentenceHtml } from "@witnessai/schema";
import { requireRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { guideHtmlDocument, guideImageDataUrls, loadRunGuide } from "@/lib/run-guide";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fileName(title: string, extension: string) {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "guide";
  return `${slug}.${extension}`;
}

/** A run as a how-to guide: `?format=md` (text) or `?format=html` (one file, screenshots inside). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { run } = await requireRun(id, "viewer");
    const guide = await loadRunGuide(run.id);
    if (!guide || guide.steps.length === 0) {
      return NextResponse.json({ error: "This run has no steps to make a guide from" }, { status: 404 });
    }
    const format = new URL(request.url).searchParams.get("format") ?? "md";
    if (format === "html") {
      const html = guideHtmlDocument(guide, await guideImageDataUrls(guide), guideSentenceHtml);
      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName(guide.title, "html")}"`,
          "Cache-Control": "no-store",
        },
      });
    }
    return new Response(guideMarkdown(guide), {
      headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not make the guide" }, { status: 500 });
  }
}
