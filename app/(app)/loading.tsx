import { ListPageSkeleton } from "@/components/Skeleton";

// Shown at once while any page of the app is opening (pages with their own loading.tsx show a more exact shape).
export default function Loading() {
  return <ListPageSkeleton search={false} cols={4} rows={6} />;
}
