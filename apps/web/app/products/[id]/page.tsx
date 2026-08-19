import { Workbench } from "@/components/workbench";
import { clerkEnabled } from "@/lib/auth-env";

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Workbench productId={id} clerk={clerkEnabled()} />;
}
