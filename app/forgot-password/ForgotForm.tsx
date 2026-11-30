"use client";

import Link from "next/link";
import { useState } from "react";

export default function ForgotForm({ shopName, logo }: { shopName: string; logo: string | null }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      if (!res.ok) throw new Error();
      setDone(true); // the same message is shown whether or not the email is registered
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 to-white px-4">
      <div className="card w-full max-w-sm p-6 sm:p-8">
        <div className="mb-5 text-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="mx-auto max-h-16 max-w-[160px] object-contain" />
          ) : (
            <div className="text-4xl">👓</div>
          )}
          <h1 className="mt-2 text-xl font-bold text-indigo-700">{shopName}</h1>
          <p className="mt-1 text-sm text-gray-500">Forgot your password?</p>
        </div>

        {done ? (
          <div className="space-y-4 text-center">
            <p className="rounded-lg bg-green-50 px-3 py-3 text-sm text-green-800">If this email is registered, you&apos;ll receive a link to reset your password shortly. It is valid for 1 hour.</p>
            <Link href="/login" className="btn-secondary w-full">Back to login</Link>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="mb-3 text-sm text-gray-600">Enter the email address of your Super Admin or Manager account and we&apos;ll send you a reset link.</p>
            <label className="label" htmlFor="fp-email">Email</label>
            <input id="fp-email" type="email" className="input mb-4" autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="submit" className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>
            <p className="mt-4 text-center text-sm">
              <Link href="/login" className="font-medium text-indigo-600 hover:underline">Back to login</Link>
            </p>
            <p className="mt-4 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500">Staff accounts don&apos;t use email: ask a Super Admin to reset your password.</p>
          </form>
        )}
      </div>
    </main>
  );
}
