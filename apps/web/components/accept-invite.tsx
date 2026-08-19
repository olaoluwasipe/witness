"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export function AcceptInvite() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [status, setStatus] = useState("Loading invite…");
  const [detail, setDetail] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string | null>(null);
  const [signInHref, setSignInHref] = useState("/sign-in");

  useEffect(() => {
    const token = params.token;
    if (!token) {
      setStatus("Invite not found");
      return;
    }
    setSignInHref(`/sign-in?redirect_url=/invite/${token}`);
    void fetch(`/api/invites/${token}`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json()) as {
          error?: string;
          workspace?: { name: string };
          email?: string;
        };
        if (!response.ok) {
          throw new Error(data.error ?? "Invite not found or expired");
        }
        setWorkspace(data.workspace?.name ?? "this workspace");
        const emailHint = data.email ? `Sign in as ${data.email} to join.` : "Sign in to join.";
        setDetail(emailHint);
        setStatus("Accepting…");
        const accept = await fetch(`/api/invites/${token}`, { method: "POST" });
        const accepted = (await accept.json()) as { error?: string };
        if (accept.status === 401) {
          setStatus("Sign in to accept this invite");
          return;
        }
        if (!accept.ok) {
          throw new Error(accepted.error ?? "Could not accept invite");
        }
        router.push("/");
      })
      .catch((err: unknown) => {
        setStatus(err instanceof Error ? err.message : "Could not accept invite");
      });
  }, [params.token, router]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-zinc-950 px-6 text-center text-sm text-zinc-300">
      <p>{status}</p>
      {workspace ? <p className="text-zinc-500">{workspace}</p> : null}
      {detail ? <p className="text-xs text-zinc-500">{detail}</p> : null}
      <Link href={signInHref} className="text-[11px] text-zinc-400 underline">
        Sign in
      </Link>
    </div>
  );
}
