"use client";

import { UserButton } from "@clerk/nextjs";
import Link from "next/link";

export function UserMenu({ clerk }: { clerk: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Link href="/settings/members" className="text-[11px] text-zinc-400 hover:text-zinc-200">
        Members
      </Link>
      {clerk ? (
        <UserButton />
      ) : (
        <span className="text-[11px] text-zinc-500">Local</span>
      )}
    </div>
  );
}
