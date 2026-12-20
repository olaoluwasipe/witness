import { recordSessionKey } from "@witnessai/schema";
import { getRedis } from "@/lib/redis";
import { cookies, headers } from "next/headers";
import { prisma } from "@witnessai/db";
import { clerkEnabled, isAuthBypass, isOpenAccess, signInMissing } from "@/lib/auth-env";
import { hashApiToken } from "@/lib/api-token";
import { ensureHelloFixture } from "@/lib/bootstrap";

export { clerkEnabled, isAuthBypass } from "@/lib/auth-env";

export const WORKSPACE_COOKIE = "witnessai.workspaceId";

export const ROLES = ["viewer", "member", "admin", "owner"] as const;
export type Role = (typeof ROLES)[number];

const ROLE_RANK: Record<Role, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export type Access = {
  user: { id: string; email: string; name: string | null; clerkUserId: string };
  workspace: { id: string; name: string };
  role: Role;
  apiTokenId?: string;
};

export class AccessError extends Error {
  constructor(
    readonly status: 401 | 403 | 404,
    message: string,
  ) {
    super(message);
    this.name = "AccessError";
  }
}

export function isRole(value: string): value is Role {
  return ROLES.includes(value as Role);
}

export function roleAtLeast(role: Role, min: Role) {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export function capabilities(role: Role) {
  return {
    role,
    canRun: roleAtLeast(role, "member"),
    canEdit: roleAtLeast(role, "member"),
    canManage: roleAtLeast(role, "admin"),
    canInvite: roleAtLeast(role, "admin"),
    canOwn: role === "owner",
  };
}

export async function requireAccess(options: { minRole?: Role } = {}): Promise<Access> {
  const minRole = options.minRole ?? "viewer";
  const tokenAccess = await accessFromBearer();
  if (tokenAccess) {
    if (!roleAtLeast(tokenAccess.role, minRole)) {
      throw new AccessError(403, "You do not have permission to do that");
    }
    return tokenAccess;
  }
  const user = await upsertCurrentUser();
  const { workspace, role } = await resolveWorkspace(user.id);
  if (!roleAtLeast(role, minRole)) {
    throw new AccessError(403, "You do not have permission to do that");
  }
  return { user, workspace, role };
}

const TOKEN_TOUCH_MS = 5 * 60 * 1000;
/** Token write events older than this are pruned. */
const TOKEN_EVENT_KEEP_MS = 90 * 24 * 60 * 60_000;

async function accessFromBearer(): Promise<Access | null> {
  const authorization = (await headers()).get("authorization");
  if (!authorization || !authorization.toLowerCase().startsWith("bearer")) {
    return null;
  }
  const match = /^bearer\s+(.+)$/i.exec(authorization.trim());
  const raw = match?.[1]?.trim();
  if (!raw) {
    throw new AccessError(401, "Invalid API token");
  }
  const token = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(raw) },
    include: { workspace: true, createdBy: true },
  });
  if (!token) {
    throw new AccessError(401, "Invalid API token");
  }
  const now = new Date();
  if (token.expiresAt && token.expiresAt <= now) {
    throw new AccessError(401, "API token expired. Create a new one on Members.");
  }
  const requestHeaders = await headers();
  const method = (requestHeaders.get("x-witness-method") ?? "").toUpperCase();
  const path = requestHeaders.get("x-witness-path") ?? "";
  if (!method) {
    // The middleware always sets these; without them we can't tell a delete from a read.
    throw new AccessError(403, "API token request could not be checked");
  }
  if (method === "DELETE") {
    throw new AccessError(403, "API tokens can't delete. Do it from Witness while signed in.");
  }
  if (method !== "GET" && method !== "HEAD") {
    // Writes are rare next to CI's polling GETs; keep each one so admins can see what a token changed.
    await prisma.apiTokenEvent
      .create({ data: { tokenId: token.id, method, path: path.slice(0, 500) } })
      .catch(() => undefined);
    if (Math.random() < 0.02) {
      await prisma.apiTokenEvent
        .deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - TOKEN_EVENT_KEEP_MS) } } })
        .catch(() => undefined);
    }
  }
  // CI polls suite runs in a loop; record use at most every few minutes, not on every call.
  if (!token.lastUsedAt || now.getTime() - token.lastUsedAt.getTime() > TOKEN_TOUCH_MS) {
    await prisma.apiToken
      .update({ where: { id: token.id }, data: { lastUsedAt: now } })
      .catch(() => undefined);
  }
  return {
    user: {
      id: token.createdBy.id,
      email: token.createdBy.email,
      name: token.createdBy.name,
      clerkUserId: token.createdBy.clerkUserId,
    },
    workspace: { id: token.workspace.id, name: token.workspace.name },
    role: "member",
    apiTokenId: token.id,
  };
}

export async function requireTarget(id: string, minRole: Role = "viewer") {
  const access = await requireAccess({ minRole });
  const target = await prisma.target.findFirst({
    where: { id, workspaceId: access.workspace.id },
  });
  if (!target) {
    throw new AccessError(404, "Product not found");
  }
  return { ...access, target };
}

export async function requireCase(id: string, minRole: Role = "viewer") {
  const access = await requireAccess({ minRole });
  const testCase = await prisma.case.findFirst({
    where: { id, workspaceId: access.workspace.id },
    include: { target: true },
  });
  if (!testCase) {
    throw new AccessError(404, "Case not found");
  }
  return { ...access, testCase };
}

export async function requireRun(id: string, minRole: Role = "viewer") {
  const access = await requireAccess({ minRole });
  const run = await prisma.run.findFirst({
    where: {
      id,
      OR: [{ target: { workspaceId: access.workspace.id } }, { case: { workspaceId: access.workspace.id } }],
    },
  });
  if (!run) {
    throw new AccessError(404, "Run not found");
  }
  return { ...access, run };
}

export async function requireSuiteRun(id: string, minRole: Role = "viewer") {
  const access = await requireAccess({ minRole });
  const suiteRun = await prisma.suiteRun.findFirst({
    where: { id, workspaceId: access.workspace.id },
  });
  if (!suiteRun) {
    throw new AccessError(404, "Suite run not found");
  }
  return { ...access, suiteRun };
}

/**
 * A recording belongs to the person who started it: others in the workspace get 404, since it
 * drives a browser that may be signed in with a saved login.
 */
export async function requireRecording(id: string) {
  const access = await requireAccess({ minRole: "member" });
  const session = await getRedis().hgetall(recordSessionKey(id));
  if (!session.targetId || session.workspaceId !== access.workspace.id || session.userId !== access.user.id) {
    throw new AccessError(404, "Recording not found");
  }
  return { ...access, recording: { id, targetId: session.targetId, ended: session.ended === "1" } };
}

export async function requireSchedule(id: string, minRole: Role = "viewer") {
  const access = await requireAccess({ minRole });
  const schedule = await prisma.schedule.findFirst({
    where: { id, workspaceId: access.workspace.id },
  });
  if (!schedule) {
    throw new AccessError(404, "Schedule not found");
  }
  return { ...access, schedule };
}

export async function listUserWorkspaces(userId: string) {
  const rows = await prisma.membership.findMany({
    where: { userId },
    include: { workspace: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) => ({
    id: row.workspace.id,
    name: row.workspace.name,
    role: isRole(row.role) ? row.role : "viewer",
  }));
}

export async function switchWorkspace(userId: string, workspaceId: string) {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { workspace: true },
  });
  if (!membership) {
    throw new AccessError(404, "Workspace not found");
  }
  const jar = await cookies();
  jar.set(WORKSPACE_COOKIE, workspaceId, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
  });
  return membership.workspace;
}

export async function createWorkspaceFor(userId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Workspace name is required");
  }
  const workspace = await prisma.workspace.create({ data: { name: trimmed } });
  await prisma.membership.create({
    data: { workspaceId: workspace.id, userId, role: "owner" },
  });
  await ensureHelloFixture(workspace.id);
  await switchWorkspace(userId, workspace.id);
  return workspace;
}

export async function deleteCurrentWorkspace(userId: string, workspaceId: string) {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!membership) {
    throw new AccessError(404, "Workspace not found");
  }
  if (membership.role !== "owner") {
    throw new AccessError(403, "Only the owner can delete this workspace");
  }
  await prisma.workspace.delete({ where: { id: workspaceId } });
  const remaining = await listUserWorkspaces(userId);
  const jar = await cookies();
  const next = remaining[0];
  if (next) {
    jar.set(WORKSPACE_COOKIE, next.id, { path: "/", sameSite: "lax", httpOnly: true });
  } else {
    jar.delete(WORKSPACE_COOKIE);
  }
  return remaining[0] ?? null;
}

// How long a stored Clerk profile (email, name) is trusted before it is refreshed.
const PROFILE_REFRESH_MS = 24 * 60 * 60 * 1000;

/**
 * Resolve the signed-in user without a Clerk API call or a write on every request.
 * `auth()` only verifies the session token locally; `currentUser()` is a network call to
 * Clerk, so it runs only for a first sign-in or when the stored profile is a day old.
 */
async function upsertCurrentUser() {
  if (signInMissing()) {
    throw new AccessError(401, "Sign-in isn't set up on this server: add the Clerk keys (see docs/deploy.md).");
  }
  if (isOpenAccess()) {
    const existing = await prisma.user.findUnique({ where: { clerkUserId: "dev-bypass" } });
    return (
      existing ??
      upsertUser({ clerkUserId: "dev-bypass", email: "dev@localhost", name: "Local tester" })
    );
  }

  const { auth, currentUser } = await import("@clerk/nextjs/server");
  const { userId } = await auth();
  if (!userId) {
    throw new AccessError(401, "Sign in");
  }

  const existing = await prisma.user.findUnique({ where: { clerkUserId: userId } });
  if (existing && Date.now() - existing.updatedAt.getTime() < PROFILE_REFRESH_MS) {
    return existing;
  }

  const clerkUser = await currentUser().catch(() => null);
  if (!clerkUser) {
    if (existing) {
      return existing;
    }
    throw new AccessError(401, "Sign in");
  }
  const email =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses[0]?.emailAddress ??
    `${userId}@users.clerk`;
  const name = [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || null;
  if (existing && existing.email === email && existing.name === name) {
    // Touch updatedAt so the next refresh waits another day.
    return prisma.user.update({ where: { id: existing.id }, data: { updatedAt: new Date() } });
  }
  return upsertUser({ clerkUserId: userId, email, name });
}

async function upsertUser(input: { clerkUserId: string; email: string; name: string | null }) {
  return prisma.user.upsert({
    where: { clerkUserId: input.clerkUserId },
    create: input,
    update: { email: input.email, name: input.name },
  });
}

async function resolveWorkspace(userId: string) {
  const workspaces = await listUserWorkspaces(userId);
  if (workspaces.length === 0) {
    const claimed = await claimOrCreateWorkspace(userId);
    return { workspace: claimed, role: "owner" as const };
  }

  const jar = await cookies();
  const preferred = jar.get(WORKSPACE_COOKIE)?.value;
  const current = workspaces.find((item) => item.id === preferred) ?? workspaces[0];
  if (!current) {
    throw new AccessError(404, "Workspace not found");
  }
  if (preferred !== current.id) {
    jar.set(WORKSPACE_COOKIE, current.id, { path: "/", sameSite: "lax", httpOnly: true });
  }
  return { workspace: { id: current.id, name: current.name }, role: current.role };
}

async function claimOrCreateWorkspace(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const local = await prisma.workspace.findFirst({
    orderBy: { createdAt: "asc" },
    include: { memberships: true },
  });
  if (local && local.memberships.length === 0) {
    await prisma.membership.create({
      data: { workspaceId: local.id, userId, role: "owner" },
    });
    await ensureHelloFixture(local.id);
    return { id: local.id, name: local.name };
  }

  const name = workspaceNameFor(user?.name, user?.email);
  const workspace = await prisma.workspace.create({ data: { name } });
  await prisma.membership.create({
    data: { workspaceId: workspace.id, userId, role: "owner" },
  });
  await ensureHelloFixture(workspace.id);
  return workspace;
}

function workspaceNameFor(name: string | null | undefined, email: string | null | undefined) {
  const base = name?.trim() || email?.split("@")[0] || "Personal";
  return `${base}'s workspace`;
}
