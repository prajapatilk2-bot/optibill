import { ListPageSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return <ListPageSkeleton title="Recycle Bin" button={false} cols={4} />;
}
