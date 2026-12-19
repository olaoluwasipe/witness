import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { ZodError } from "zod";
import { requireSchedule } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { listSchedules, scheduleData, schedulePatchSchema } from "@/lib/schedules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admins: change, pause, resume, or `runNow` a schedule. */
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { schedule } = await requireSchedule(id, "admin");
    const body = schedulePatchSchema.parse(await request.json());
    const resumed = body.enabled === true && !schedule.enabled;
    await prisma.schedule.update({
      where: { id: schedule.id },
      data: {
        ...scheduleData(body),
        // Run now, or a resumed schedule, checks within the worker's next tick.
        ...(body.runNow || resumed ? { nextRunAt: new Date() } : {}),
      },
    });
    const updated = (await listSchedules(schedule.targetId)).find((item) => item.id === schedule.id);
    return NextResponse.json(updated);
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Invalid schedule" }, { status: 400 });
    }
    return NextResponse.json({ error: "Could not update the schedule" }, { status: 400 });
  }
}

/** Admins: stop and remove a schedule. Its past suite runs stay. */
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { schedule } = await requireSchedule(id, "admin");
    await prisma.schedule.delete({ where: { id: schedule.id } });
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not delete the schedule" }, { status: 400 });
  }
}
