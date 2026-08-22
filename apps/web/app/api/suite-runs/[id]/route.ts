import { NextResponse } from "next/server";
import { requireSuiteRun } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { loadSuiteRun, serializeSuiteRun, syncSuiteRunStatus } from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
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
    return NextResponse.json(serializeSuiteRun(loaded), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load suite run" }, { status: 400 });
  }
}
