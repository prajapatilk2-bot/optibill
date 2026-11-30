"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ResetForm({ token, name }: { token: string; name: string }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 6) return setError("Password must be at least 6 characters");
    if (password !== confirm) return setError("The two passwords don't match");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password, confirm }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Something went wrong. Please try again.");
        return;
      }
      router.replace("/login?reset=1"); // link is now used up; sign in with the new password
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <p className="mb-4 text-sm text-gray-600">Hi {name}, choose a new password.</p>
      <label className="label" htmlFor="rp-pass">New password</label>
      <input id="rp-pass" type="password" className="input mb-3" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
      <label className="label" htmlFor="rp-confirm">Confirm new password</label>
      <input id="rp-confirm" type="password" className="input mb-4" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : "Reset password"}</button>
    </form>
  );
}
