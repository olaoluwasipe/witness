import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@witnessai/db";
import { ZodError } from "zod";
import { enqueueSpecRuns } from "@/lib/queue";
import { requireTarget } from "@/lib/auth";
import { accessResponse } from "@/lib/http";
import {
  dedupeSuiteCases,
  hashSuiteRunRequest,
  isParseUnavailable,
  loadSuiteRun,
  readIdempotencyKey,
  readSuiteRunBody,
  serializeSuiteRun,
  upsertSuiteCase,
} from "@/lib/suite-run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isIdempotencyConflict(error: Prisma.PrismaClientKnownRequestError) {
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.includes("idempotencyKey");
  }
  return typeof target === "string" && target.includes("idempotencyKey");
}

async function replaySuiteRun(id: string) {
  const loaded = await loadSuiteRun(id);
  if (!loaded) {
    return NextResponse.json({ error: "Suite run not found" }, { status: 404 });
  }
  return NextResponse.json({ ...serializeSuiteRun(loaded), idempotent: true });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id: targetId } = await context.params;
  let workspaceId: string | undefined;
  let idempotencyKey: string | null = null;
  let requestHash = "";

  try {
    const body = await readSuiteRunBody(request);
    const access = await requireTarget(targetId, "member");
    workspaceId = access.workspace.id;
    idempotencyKey = readIdempotencyKey(request);
    requestHash = hashSuiteRunRequest(body);

    if (idempotencyKey) {
      const existing = await prisma.suiteRun.findFirst({
        where: { workspaceId: access.workspace.id, idempotencyKey },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          return NextResponse.json(
            { error: "Idempotency-Key was reused with a different body" },
            { status: 409 },
          );
        }
        return replaySuiteRun(existing.id);
      }
    }

    const uniqueCases = dedupeSuiteCases(body.cases);
    const resolved: Array<{ testCase: { id: string; spec: unknown }; created: boolean }> = [];
    for (const item of uniqueCases) {
      resolved.push(await upsertSuiteCase(access.target, item));
    }

    const suiteRun = await prisma.suiteRun.create({
      data: {
        workspaceId: access.workspace.id,
        targetId: access.target.id,
        idempotencyKey,
        requestHash,
        status: "queued",
        baseUrlOverride: body.baseUrl,
        retries: body.retries ?? 1,
        createdById: access.user.id,
        createdByTokenId: access.apiTokenId,
      },
    });

    const createdByCaseId = new Map<string, boolean>();
    for (const { testCase, created } of resolved) {
      createdByCaseId.set(testCase.id, created);
    }
    const runs = await prisma.run.createManyAndReturn({
      data: resolved.map(({ testCase }) => ({
        status: "queued",
        caseId: testCase.id,
        targetId: access.target.id,
        suiteRunId: suiteRun.id,
        specSnapshot: testCase.spec ?? undefined,
        baseUrlOverride: body.baseUrl,
      })),
      select: { id: true, caseId: true },
    });
    const runIdByCase = new Map(runs.map((run) => [run.caseId, run.id]));
    await enqueueSpecRuns(
      resolved.flatMap(({ testCase }) => runIdByCase.get(testCase.id) ?? []),
    );

    const loaded = await loadSuiteRun(suiteRun.id);
    if (!loaded) {
      return NextResponse.json({ error: "Suite run not found" }, { status: 404 });
    }
    return NextResponse.json({ ...serializeSuiteRun(loaded, { createdByCaseId }), idempotent: false }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && isIdempotencyConflict(error)) {
      if (idempotencyKey && workspaceId) {
        const existing = await prisma.suiteRun.findFirst({
          where: { workspaceId, idempotencyKey },
        });
        if (existing && existing.requestHash === requestHash) {
          return replaySuiteRun(existing.id);
        }
      }
      return NextResponse.json({ error: "Idempotency-Key was reused with a different body" }, { status: 409 });
    }
    const denied = accessResponse(error);
    if (denied) {
      return denied;
    }
    if (isParseUnavailable(error)) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "Choose cases to run" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Could not start suite run";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
