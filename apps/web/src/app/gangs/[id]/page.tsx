import { GangRoom } from "@/components/GangRoom";
export default async function GangPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GangRoom id={decodeURIComponent(id)} />;
}
