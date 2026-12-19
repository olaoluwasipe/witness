"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UserMenu } from "@/components/user-menu";

type Member = { userId: string; email: string; name: string | null; role: string };
type Invite = { id: string; email: string; role: string; expiresAt: string };
type ApiToken = {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  recentWrites: Array<{ method: string; path: string; at: string }>;
};

const TOKEN_EXPIRY = [
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
  { label: "1 year", value: 365 },
  { label: "Never", value: null },
] as const;

function shortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function tokenStatus(token: ApiToken) {
  const used = token.lastUsedAt ? `last used ${shortDate(token.lastUsedAt)}` : "never used";
  if (!token.expiresAt) return `${used} · never expires`;
  return new Date(token.expiresAt) <= new Date()
    ? `${used} · expired ${shortDate(token.expiresAt)}`
    : `${used} · expires ${shortDate(token.expiresAt)}`;
}

export function MembersSettings({ clerk }: { clerk: boolean }) {
  const [role, setRole] = useState("viewer");
  const [workspaceName, setWorkspaceName] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [tokenName, setTokenName] = useState("CI");
  const [tokenExpiry, setTokenExpiry] = useState<number | null>(90);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canInvite = role === "owner" || role === "admin";
  const canOwn = role === "owner";

  async function load() {
    const [workspaceRes, membersRes, tokensRes] = await Promise.all([
      fetch("/api/workspace", { cache: "no-store" }),
      fetch("/api/workspace/members", { cache: "no-store" }),
      fetch("/api/workspace/tokens", { cache: "no-store" }),
    ]);
    if (!workspaceRes.ok || !membersRes.ok) {
      throw new Error("Could not load members");
    }
    const workspaceData = (await workspaceRes.json()) as { workspace: { name: string; role: string } };
    const memberData = (await membersRes.json()) as { role: string; members: Member[]; invites: Invite[] };
    setWorkspaceName(workspaceData.workspace.name);
    setRole(memberData.role);
    setMembers(memberData.members);
    setInvites(memberData.invites);
    if (tokensRes.ok) {
      const tokenData = (await tokensRes.json()) as { tokens: ApiToken[] };
      setTokens(tokenData.tokens);
    } else {
      setTokens([]);
    }
  }

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Load failed");
    });
  }, []);

  async function sendInvite() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/workspace/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role: inviteRole }),
      });
      const data = (await response.json()) as { error?: string; url?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not send invite");
      }
      setEmail("");
      setNotice(data.url ? `Invite created. Share ${data.url}` : `Invite sent to ${email}`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not send invite");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(userId: string, next: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/workspace/members/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: next }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not update role");
      }
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not update role");
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(userId: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/workspace/members/${userId}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not remove member");
      }
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not remove member");
    } finally {
      setBusy(false);
    }
  }

  async function createToken() {
    setBusy(true);
    setError(null);
    setNotice(null);
    setCreatedToken(null);
    try {
      const response = await fetch("/api/workspace/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: tokenName, expiresInDays: tokenExpiry }),
      });
      const data = (await response.json()) as { error?: string; token?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not create token");
      }
      setTokenName("CI");
      setCreatedToken(data.token ?? null);
      setNotice("Copy the token now. It is not shown again.");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not create token");
    } finally {
      setBusy(false);
    }
  }

  async function revokeToken(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/workspace/tokens", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not revoke token");
      }
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not revoke token");
    } finally {
      setBusy(false);
    }
  }

  async function deleteWorkspace() {
    if (!window.confirm(`Delete ${workspaceName || "this workspace"} and all of its products?`)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/workspace", { method: "DELETE" });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Could not delete workspace");
      }
      window.location.href = "/";
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not delete workspace");
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-200">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-4">
        <div className="flex items-center gap-3 text-sm">
          <Link href="/" className="text-zinc-400 hover:text-zinc-100">
            Products
          </Link>
          <span className="text-zinc-600">/</span>
          <span className="text-zinc-100">Members</span>
          {workspaceName ? <span className="text-zinc-500">· {workspaceName}</span> : null}
        </div>
        <UserMenu clerk={clerk} />
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-8 py-10">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-8">
          {error ? (
            <p className="text-xs text-red-400" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? <p className="text-xs text-emerald-400">{notice}</p> : null}
          {canInvite ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void sendInvite();
              }}
            >
              <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-zinc-500">
                Invite email
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-zinc-500">
                Role
                <select
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value)}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                >
                  <option value="viewer">viewer</option>
                  <option value="member">member</option>
                  <option value="admin">admin</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
              >
                {busy ? "Sending…" : "Invite"}
              </button>
            </form>
          ) : null}
          <section>
            <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">People</h2>
            <ul className="mt-3 divide-y divide-zinc-800 border-t border-zinc-800">
              {members.map((member) => (
                <li key={member.userId} className="flex items-center justify-between gap-3 py-3">
                  <span>
                    <span className="block text-sm text-zinc-100">{member.name ?? member.email}</span>
                    <span className="text-xs text-zinc-500">{member.email}</span>
                  </span>
                  {canInvite ? (
                    <span className="flex items-center gap-2">
                      <select
                        value={member.role}
                        disabled={busy || (member.role === "owner" && !canOwn)}
                        onChange={(event) => void changeRole(member.userId, event.target.value)}
                        className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                      >
                        <option value="viewer">viewer</option>
                        <option value="member">member</option>
                        <option value="admin">admin</option>
                        {canOwn || member.role === "owner" ? <option value="owner">owner</option> : null}
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void removeMember(member.userId)}
                        className="text-[11px] text-zinc-500 hover:text-red-300"
                      >
                        Remove
                      </button>
                    </span>
                  ) : (
                    <span className="text-xs text-zinc-500">{member.role}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
          {canInvite ? (
            <section>
              <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">API tokens</h2>
              <p className="mt-2 text-xs text-zinc-500">
                For CI and git hooks. A token can run and update cases as a member, but can&apos;t delete anything. Clerk stays for people.
              </p>
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void createToken();
                }}
              >
                <label className="flex min-w-40 flex-1 flex-col gap-1 text-xs text-zinc-500">
                  Name
                  <input
                    required
                    value={tokenName}
                    onChange={(event) => setTokenName(event.target.value)}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  Expires
                  <select
                    value={tokenExpiry === null ? "never" : String(tokenExpiry)}
                    onChange={(event) => setTokenExpiry(event.target.value === "never" ? null : Number(event.target.value))}
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100"
                  >
                    {TOKEN_EXPIRY.map((option) => (
                      <option key={option.label} value={option.value === null ? "never" : String(option.value)}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-900 disabled:opacity-40"
                >
                  {busy ? "Creating…" : "Create token"}
                </button>
              </form>
              {createdToken ? (
                <p className="mt-3 break-all rounded-md border border-emerald-900 bg-emerald-950/40 px-2 py-2 font-mono text-[11px] text-emerald-300">
                  {createdToken}
                </p>
              ) : null}
              <ul className="mt-3 divide-y divide-zinc-800 border-t border-zinc-800">
                {tokens.length === 0 ? (
                  <li className="py-3 text-xs text-zinc-500">No tokens yet.</li>
                ) : (
                  tokens.map((token) => (
                    <li key={token.id} className="flex items-start justify-between gap-3 py-3">
                      <span className="min-w-0">
                        <span className="block text-sm text-zinc-100">{token.name}</span>
                        <span className="font-mono text-xs text-zinc-500">{token.prefix}…</span>
                        <span className="block text-[11px] text-zinc-500">{tokenStatus(token)}</span>
                        {token.recentWrites.length > 0 ? (
                          <details className="mt-1 text-[11px] text-zinc-500">
                            <summary className="cursor-pointer hover:text-zinc-300">Recent changes</summary>
                            <ul className="mt-1 space-y-0.5 font-mono">
                              {token.recentWrites.map((write, index) => (
                                <li key={`${write.at}-${index}`} className="truncate">
                                  {new Date(write.at).toLocaleString()} {write.method} {write.path}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void revokeToken(token.id)}
                        className="text-[11px] text-zinc-500 hover:text-red-300"
                      >
                        Revoke
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </section>
          ) : null}
          {invites.length > 0 ? (
            <section>
              <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">Pending</h2>
              <ul className="mt-3 divide-y divide-zinc-800 border-t border-zinc-800">
                {invites.map((invite) => (
                  <li key={invite.id} className="flex items-center justify-between py-3 text-sm">
                    <span className="text-zinc-200">{invite.email}</span>
                    <span className="text-xs text-zinc-500">{invite.role}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {canOwn ? (
            <section>
              <h2 className="text-xs font-semibold tracking-wider text-zinc-500 uppercase">Danger</h2>
              <p className="mt-2 text-xs text-zinc-500">Deletes this workspace, its products, cases, and runs.</p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void deleteWorkspace()}
                className="mt-3 text-[11px] text-red-400 hover:text-red-300 disabled:opacity-40"
              >
                Delete workspace
              </button>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
