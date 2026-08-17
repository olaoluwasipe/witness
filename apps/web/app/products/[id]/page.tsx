import { Workbench } from "@/components/workbench";

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <Workbench productId={id} />;
}
