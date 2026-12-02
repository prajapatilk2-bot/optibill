import { redirect } from "next/navigation";

// /reset-password?token=… -> /reset-password/<token> (the page that checks the link and asks for the new password)
export default function ResetPasswordRedirect({ searchParams }: { searchParams: { token?: string } }) {
  const t = typeof searchParams.token === "string" ? searchParams.token.trim() : "";
  redirect(/^[0-9a-zA-Z-]{20,100}$/.test(t) ? `/reset-password/${t}` : "/forgot-password");
}
