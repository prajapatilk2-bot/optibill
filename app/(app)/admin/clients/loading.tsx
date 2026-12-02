import { ListPageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return <ListPageSkeleton title="Clients" search={false} cols={7} rows={6} />;
}
