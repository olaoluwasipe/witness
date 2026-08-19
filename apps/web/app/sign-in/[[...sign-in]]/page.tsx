import { SignIn } from "@clerk/nextjs";
import { clerkEnabled } from "@/lib/auth-env";
import Link from "next/link";

export default function SignInPage() {
  if (!clerkEnabled()) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-zinc-950 text-sm text-zinc-400">
        <p>DEV_AUTH_BYPASS is on. Clerk sign-in is skipped.</p>
        <Link href="/" className="text-zinc-200 underline">
          Open products
        </Link>
      </div>
    );
  }
  return (
    <div className="flex h-full items-center justify-center bg-zinc-950">
      <SignIn />
    </div>
  );
}
