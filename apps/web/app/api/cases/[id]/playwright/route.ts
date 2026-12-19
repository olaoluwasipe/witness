import { NextResponse } from "next/server";
import { caseSpecSchema, parseLoginCatalog, playwrightFileName, playwrightSpec } from "@witnessai/schema";
import { requireCase } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One case as a Playwright test file. Secret values are never written; the file reads them from env. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { testCase } = await requireCase(id, "viewer");
    const spec = caseSpecSchema.safeParse(testCase.spec);
    if (!spec.success) {
      return NextResponse.json({ error: "This case has no steps to export" }, { status: 422 });
    }
    const source = playwrightSpec({
      product: testCase.target?.name ?? testCase.title,
      baseUrl: testCase.target?.baseUrl ?? null,
      logins: parseLoginCatalog(testCase.target?.loginRecipe),
      viewports: testCase.target?.viewport,
      cases: [{ title: testCase.title, spec: spec.data }],
    });
    return new Response(source, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${playwrightFileName(testCase.title)}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not export the case" }, { status: 500 });
  }
}
