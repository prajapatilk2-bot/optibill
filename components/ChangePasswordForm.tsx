"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";

interface OtpStep {
  email: string; // masked
  expiresAt: number; // ms
  resendAt: number; // ms: "Resend" works from then on
}
interface Reply {
  requiresOtp?: boolean;
  sent?: boolean;
  email?: string;
  expiresInSec?: number;
  resendInSec?: number;
}

/**
 * Choose a new password. `first` = the first-login screen (a temporary password was given): no current password is asked.
 * Otherwise (Settings → Account) the current password is required.
 * If the account has an email address, the server emails a 6-digit code after "Change password" and the same page asks for it
 * (valid 10 minutes, "Resend" once a minute); the password only changes once the code is entered. No email: it changes straight away.
 */
export default function ChangePasswordForm({ first = false }: { first?: boolean }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<OtpStep | null>(null);
  const [code, setCode] = useState("");
  const [now, setNow] = useState(() => Date.now());

  // one tick a second while the code box is open (expiry + resend countdowns)
  useEffect(() => {
    if (!step) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [step]);

  const payload = { currentPassword: first ? undefined : current, password, confirm };

  function openStep(r: Reply) {
    setStep({ email: r.email ?? "your email", expiresAt: Date.now() + (r.expiresInSec ?? 600) * 1000, resendAt: Date.now() + (r.resendInSec ?? 60) * 1000 });
    setNow(Date.now());
  }

  function done() {
    setCurrent("");
    setPassword("");
    setConfirm("");
    setCode("");
    setStep(null);
    if (first) {
      // a full page load, not a client-side navigation: the browser sends the new login cookie, and no cached page from before
      // the change (which would redirect back here) can be shown
      window.location.assign("/dashboard");
    } else toast.success("Password changed");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!step) {
      if (!first && !current) return setError("Enter your current password");
      if (password.length < 6) return setError("The new password must be at least 6 characters");
      if (password !== confirm) return setError("The two passwords don't match");
    } else if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from the email");
    setBusy(true);
    try {
      const r = await api<Reply>("/api/auth/change-password", { method: "POST", json: step ? { ...payload, otp: code.trim() } : payload });
      if (r?.requiresOtp) {
        openStep(r);
        toast.success(`Verification code sent to ${r.email}`);
      } else done();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError("");
    setBusy(true);
    try {
      const r = await api<Reply>("/api/auth/change-password", { method: "POST", json: payload });
      if (r?.requiresOtp) {
        openStep(r);
        setCode("");
        toast.success(r.sent ? `New code sent to ${r.email}` : "A code was just sent: please use it");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const resendIn = step ? Math.max(0, Math.ceil((step.resendAt - now) / 1000)) : 0;
  const left = step ? Math.max(0, Math.floor((step.expiresAt - now) / 1000)) : 0;
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <form onSubmit={submit} className="space-y-3">
      {!first && (
        <div>
          <label className="label" htmlFor="cp-current">Current password</label>
          <input id="cp-current" className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} readOnly={!!step} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="cp-new">New password</label>
        <input id="cp-new" className="input" type="password" autoComplete="new-password" autoFocus={first} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" readOnly={!!step} />
      </div>
      <div>
        <label className="label" htmlFor="cp-confirm">Confirm new password</label>
        <input id="cp-confirm" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} readOnly={!!step} />
      </div>

      {step && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3" role="group" aria-label="Email verification">
          <p className="mb-1 text-sm font-medium text-indigo-900">✉️ Code sent to {step.email}</p>
          <label className="label" htmlFor="cp-otp">Enter the 6-digit code sent to {step.email}</label>
          <input
            id="cp-otp"
            className="input max-w-[12rem] text-center text-lg font-semibold tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="······"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          />
          <p className="mt-1.5 text-xs text-gray-600">
            {left > 0 ? <>The code expires in <b>{mmss}</b>.</> : <span className="text-red-600">The code has expired.</span>}{" "}
            {resendIn > 0 ? (
              <span className="text-gray-500">Resend in {resendIn}s</span>
            ) : (
              <button type="button" className="font-semibold text-indigo-700 underline" onClick={resend} disabled={busy}>Resend code</button>
            )}
          </p>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>
          {busy ? "Please wait…" : step ? "Verify and change password" : first ? "Set new password" : "Change password"}
        </button>
        {step && (
          <button type="button" className="text-sm text-gray-600 underline" onClick={() => { setStep(null); setCode(""); setError(""); }} disabled={busy}>
            Change details
          </button>
        )}
      </div>
    </form>
  );
}
