"use client";

import { PageHeader } from "@/components/ui";
import { useUser } from "@/components/SessionContext";
import ChangePasswordForm from "@/components/ChangePasswordForm";

// Everyone can change their own password here (Settings → Account shows the same form).
export default function AccountPage() {
  const user = useUser();
  return (
    <>
      <PageHeader title="My Account" />
      <section className="card max-w-md space-y-3 p-4 sm:p-5">
        <p className="text-sm text-gray-600">Signed in as <b>{user.name}</b> ({user.username}).</p>
        <h2 className="font-semibold text-gray-900">Change password</h2>
        <ChangePasswordForm />
      </section>
    </>
  );
}
