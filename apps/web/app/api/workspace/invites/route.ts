import { createHash, randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { z, ZodError } from "zod";
import { requireAccess } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { sendMail } from "@/lib/mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  email: z.string().email("Use a valid email"),
  role: z.enum(["viewer", "member", "admin"]),
});

export function hashInviteToken(raw: string) {
  return createHash("sha256").update(raw).digest("hex");
}

export async function POST(request: Request) {
  try {
    const access = await requireAccess({ minRole: "admin" });
    const body = bodySchema.parse(await request.json());
    const email = body.email.trim().toLowerCase();

    const existingUser = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (existingUser) {
      const member = await prisma.membership.findUnique({
        where: { workspaceId_userId: { workspaceId: access.workspace.id, userId: existingUser.id } },
      });
      if (member) {
        return NextResponse.json({ error: "That person is already a member" }, { status: 400 });
      }
    }

    const raw = randomBytes(32).toString("hex");
    const tokenHash = hashInviteToken(raw);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await prisma.invitation.deleteMany({
      where: { workspaceId: access.workspace.id, email, acceptedAt: null },
    });
    await prisma.invitation.create({
      data: {
        workspaceId: access.workspace.id,
        email,
        role: body.role,
        tokenHash,
        expiresAt,
        invitedById: access.user.id,
      },
    });

    const origin = process.env.WEB_URL ?? "http://localhost:3201";
    const url = `${origin.replace(/\/$/, "")}/invite/${raw}`;
    await sendMail({
      to: email,
      subject: `Join ${access.workspace.name} on WitnessAI`,
      text: `${access.user.name ?? access.user.email} invited you to ${access.workspace.name} as ${body.role}.\n\n${url}\n\nThis link expires in 7 days.`,
      html: `<p>${access.user.name ?? access.user.email} invited you to <strong>${access.workspace.name}</strong> as ${body.role}.</p><p><a href="${url}">Accept the invite</a></p><p>This link expires in 7 days.</p>`,
    });

    return NextResponse.json({ sent: true, email, role: body.role, url: process.env.MAIL_DRIVER ? undefined : url });
  } catch (error) {
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Email and role are required" }, { status: 400 });
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not send invite" }, { status: 400 });
  }
}
