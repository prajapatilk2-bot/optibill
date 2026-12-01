"use client";

import { useRef, useState } from "react";
import { Modal } from "@/components/ui";

/**
 * "Confirm your password" dialog. `onConfirm(password)` does the work and throws an Error when the password is wrong
 * (its message is shown under the field and the box is cleared); resolving closes nothing by itself: the caller does.
 * The password lives only in this component's state while the dialog is open and is never logged.
 */
export default function PasswordConfirmModal({ title, hint, onConfirm, onCancel }: { title: string; hint?: string; onConfirm: (password: string) => Promise<void>; onCancel: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); // Enter in the field submits too
    if (busy) return;
    if (!password) {
      setError("Enter your password");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onConfirm(password);
    } catch (err) {
      setError((err as Error).message || "Something went wrong");
      setPassword(""); // a wrong password is not left sitting in the box
      input.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={() => !busy && onCancel()}>
      <form onSubmit={submit} className="space-y-3">
        {hint && <p className="text-sm text-gray-600">{hint}</p>}
        <div>
          <label className="label" htmlFor="confirm-password">Your password</label>
          <input
            id="confirm-password"
            ref={input}
            className="input"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError("");
            }}
            aria-invalid={!!error}
            aria-describedby={error ? "confirm-password-error" : undefined}
            readOnly={busy} /* read-only (not disabled) so it keeps focus for the next try */
          />
          {error && <p id="confirm-password-error" role="alert" className="mt-1 text-sm text-red-600">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? (
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden />
                Verifying…
              </span>
            ) : (
              "Confirm"
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
