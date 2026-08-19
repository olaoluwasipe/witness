import { MembersSettings } from "@/components/members-settings";
import { clerkEnabled } from "@/lib/auth-env";

export default function MembersPage() {
  return <MembersSettings clerk={clerkEnabled()} />;
}
