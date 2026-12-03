"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

export default function LoginForm({ shopName, tagline, logo }: { shopName: string; tagline: string | null; logo: string | null }) {
  const router = useRouter();
  const search = useSearchParams();
  const expired = search.has("expired");
  const justReset = search.has("reset");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(res.status === 401 ? "Invalid credentials" : data?.error || "Something went wrong, please try again");
        return;
      }
      const data = await res.json().catch(() => null);
      router.replace(data?.mustChangePassword ? "/change-password" : "/dashboard"); // a temporary password must be replaced first
      router.refresh();
    } catch {
      setError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 to-white px-4">
      <div className="w-full max-w-sm">
      <form onSubmit={submit} className="card w-full p-6 sm:p-8">
        <div className="mb-6 text-center">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="mx-auto max-h-20 max-w-[160px] object-contain" />
          ) : (
            <div className="text-4xl">👓</div>
          )}
          <h1 className="mt-2 text-2xl font-bold text-indigo-700">{shopName}</h1>
          <p className="mt-1 text-sm text-gray-500">{tagline || "Sign in to continue"}</p>
        </div>

        {justReset && !error && (
          <p className="mb-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">Password updated. Please sign in with your new password.</p>
        )}
        {expired && !error && (
          <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Your session has ended. Please sign in again.</p>
        )}

        <label className="label" htmlFor="username">Username</label>
        <input
          id="username"
          className="input mb-4"
          autoComplete="username"
          autoCapitalize="none"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          autoFocus
        />

        <label className="label" htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          className="input mb-4"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {error && (
          <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <button type="submit" className="btn-primary w-full" disabled={loading}>
          {loading ? "Signing in…" : "Login"}
        </button>

        <p className="mt-4 text-center text-sm">
          <Link href="/forgot-password" className="font-medium text-indigo-600 hover:underline">
            Forgot Password?
          </Link>
        </p>
      </form>
      <div className="mt-6 text-center text-xs text-gray-400">
        <a href="/terms" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Terms of Service</a>
        {" · "}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Privacy Policy</a>
        {" · "}
        <a href="/contact" target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">Contact</a>
      </div>
      </div>
    </main>
  );
}
