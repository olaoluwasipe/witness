import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { caseSpecSchema, parseLoginCatalog, playwrightFileName, playwrightSpec, type PlaywrightExportCase } from "@witnessai/schema";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every case in a product as one Playwright test file, in folder then title order. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "viewer");
    const rows = await prisma.case.findMany({
      where: { targetId: target.id },
      orderBy: [{ folder: "asc" }, { title: "asc" }, { id: "asc" }],
      select: { title: true, spec: true },
    });
    const cases: PlaywrightExportCase[] = [];
    for (const row of rows) {
      const spec = caseSpecSchema.safeParse(row.spec);
      if (spec.success) {
        cases.push({ title: row.title, spec: spec.data });
      }
    }
    if (cases.length === 0) {
      return NextResponse.json({ error: "This product has no cases to export" }, { status: 422 });
    }
    return new Response(playwrightSpec({ product: target.name, baseUrl: target.baseUrl, cases, logins: parseLoginCatalog(target.loginRecipe), viewports: target.viewport }), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${playwrightFileName(target.name)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not export the cases" }, { status: 500 });
  }
}
