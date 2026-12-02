"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";

/**
 * Choose a new password. `first` = the first-login screen (a temporary password was given): no current password is asked.
 * Otherwise (Settings → Account) the current password is required.
 */
export default function ChangePasswordForm({ first = false }: { first?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!first && !current) return setError("Enter your current password");
    if (password.length < 6) return setError("The new password must be at least 6 characters");
    if (password !== confirm) return setError("The two passwords don't match");
    setBusy(true);
    try {
      await api("/api/auth/change-password", { method: "POST", json: { currentPassword: first ? undefined : current, password, confirm } });
      setCurrent("");
      setPassword("");
      setConfirm("");
      if (first) {
        router.replace("/dashboard");
        router.refresh();
      } else toast.success("Password changed");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {!first && (
        <div>
          <label className="label" htmlFor="cp-current">Current password</label>
          <input id="cp-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="cp-new">New password</label>
        <input id="cp-new" className="input" type="password" autoComplete="new-password" autoFocus={first} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
      </div>
      <div>
        <label className="label" htmlFor="cp-confirm">Confirm new password</label>
        <input id="cp-confirm" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>{busy ? "Saving…" : first ? "Set new password" : "Change password"}</button>
    </form>
  );
}
