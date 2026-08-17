import { SAMPLE_CASES_CSV } from "@witnessai/schema";

export const runtime = "nodejs";

export function GET() {
  return new Response(SAMPLE_CASES_CSV, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="sample-cases.csv"',
      "Cache-Control": "no-store",
    },
  });
}
