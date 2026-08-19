import { Recents } from "@/components/recents";
import { clerkEnabled } from "@/lib/auth-env";
import { Suspense } from "react";

export default function Home() {
  return (
    <Suspense>
      <Recents clerk={clerkEnabled()} />
    </Suspense>
  );
}
