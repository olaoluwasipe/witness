import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** For load balancers and container health checks: 200 when the database answers, else 503. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Database unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
