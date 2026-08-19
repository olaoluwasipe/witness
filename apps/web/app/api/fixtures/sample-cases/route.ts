import { SAMPLE_CASES_CSV } from "@witnessai/schema";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requireAccess({ minRole: "member" });
    return new Response(SAMPLE_CASES_CSV, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="sample-cases.csv"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return accessResponse(error) ?? new Response("Could not load sample cases", { status: 400 });
  }
}
