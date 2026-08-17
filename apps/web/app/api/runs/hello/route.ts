import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { enqueueHelloRun } from "@/lib/queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const run = await prisma.run.create({
    data: { status: "queued" },
  });

  await enqueueHelloRun(run.id);

  return NextResponse.json({ id: run.id, status: run.status });
}
