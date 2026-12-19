import { NextResponse } from "next/server";
import { prisma } from "@witnessai/db";
import { slackSuiteMessage } from "@witnessai/schema";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import { productUrl } from "@/lib/suite-run";
import { openSlackWebhook, postToSlack } from "@/lib/slack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admins: send a sample message to the product's saved Slack webhook. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const { target } = await requireTarget(id, "admin");
    const stored = await prisma.target.findUnique({ where: { id: target.id }, select: { slackWebhook: true, name: true } });
    if (!stored?.slackWebhook) {
      return NextResponse.json({ error: "Save a Slack webhook first" }, { status: 400 });
    }
    const message = slackSuiteMessage({
      status: "failed",
      productName: stored.name,
      productUrl: productUrl(target.id),
      total: 1,
      passed: 0,
      failures: [{ title: "Test message from Witness", externalId: null, step: null, reason: "Alerts for this product reach this channel." }],
      flaky: [],
    });
    const sent = await postToSlack(openSlackWebhook(stored.slackWebhook), {
      ...message,
      text: `Test: ${message.text}`,
    });
    if (!sent.ok) {
      return NextResponse.json({ error: `Slack answered ${sent.status || "nothing"}: ${sent.body}` }, { status: 502 });
    }
    return NextResponse.json({ sent: true });
  } catch (error) {
    return accessResponse(error) ?? NextResponse.json({ error: "Could not send the test" }, { status: 400 });
  }
}
