import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ZodError } from "zod";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { listSchedules, scheduleData, scheduleFieldsSchema } from "@/lib/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The product's schedules and their last results. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "viewer");
    return NextResponse.json({ schedules: await listSchedules(target.id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not load schedules" }, { status: 500 });
  }
}

/** Admins: run the product's cases (or one folder) every N minutes. The first check starts soon. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await requireTarget(id, "admin");
    const body = scheduleFieldsSchema.parse(await request.json());
    const schedule = await prisma.schedule.create({
      data: {
        workspaceId: access.workspace.id,
        targetId: access.target.id,
        createdById: access.user.id,
        nextRunAt: new Date(),
        name: body.name,
        intervalMinutes: body.intervalMinutes,
        ...scheduleData(body),
      },
      select: { id: true },
    });
    const created = (await listSchedules(access.target.id)).find((item) => item.id === schedule.id);
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid schedule" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not create the schedule" }, { status: 400 });
  }
}
