import { guardPage } from "@/lib/pageGuard";

export const dynamic = "force-dynamic";

// The page is only for users with this permission (the role's defaults unless a Super Admin customised it). The APIs enforce it too.
export default async function Layout({ children }: { children: React.ReactNode }) {
  await guardPage("view_bills", "create_bills", "edit_bills");
  return <>{children}</>;
}
