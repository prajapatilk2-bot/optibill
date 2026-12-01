"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ASSIGNABLE_ROLES, ROLE_LABELS, type Role } from "@/lib/roles";
import type { SubStore, UserRow } from "@/lib/types";
import { ConfirmDialog, EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";

const blank = { name: "", username: "", email: "", password: "", role: "STAFF" as Role, subStoreId: "" };

/** Super Admins and Managers sign in with an email, so "Forgot password" can reach them. */
const usesEmail = (r: Role) => r === "SUPER_ADMIN" || r === "MANAGER";

export default function UsersPanel() {
  const toast = useToast();
  const me = useUser();
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [stores, setStores] = useState<SubStore[]>([]);
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);
  const [toggling, setToggling] = useState<UserRow | null>(null);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resetPw, setResetPw] = useState("");

  const load = useCallback(async () => {
    try {
      const [u, s] = await Promise.all([api<UserRow[]>("/api/users"), api<SubStore[]>("/api/sub-stores")]);
      setUsers(u);
      setStores(s);
    } catch (e) {
      toast.error((e as Error).message);
      setUsers([]);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  function open(u: UserRow | "new") {
    setEditing(u);
    setError("");
    setResetPw("");
    setForm(u === "new" ? blank : { name: u.name, username: u.username, email: u.email ?? "", password: "", role: u.role, subStoreId: u.subStoreId ? String(u.subStoreId) : "" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Name is required");
    if (form.role === "SUB_STORE_STAFF" && !form.subStoreId) return setError("Choose a sub-store for Sub-Store Staff");
    if (usesEmail(form.role) && !form.email.trim()) return setError("Email is required for Super Admins and Managers");
    setBusy(true);
    setError("");
    try {
      // On edit the password box is the separate "Reset Password" button below, so it is never sent from here
      const body = {
        name: form.name,
        role: form.role,
        subStoreId: form.role === "SUB_STORE_STAFF" ? Number(form.subStoreId) : null,
        email: usesEmail(form.role) ? form.email : "",
        ...(editing === "new" ? { password: form.password } : {}),
      };
      if (editing === "new") await api("/api/users", { method: "POST", json: { ...body, username: form.username } });
      else if (editing) await api(`/api/users/${editing.id}`, { method: "PUT", json: body });
      toast.success("User saved");
      setEditing(null);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (editing === "new" || !editing) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/users/${editing.id}`, { method: "PUT", json: { password: resetPw } });
      toast.success(`Password reset for ${editing.name}`);
      setResetPw("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle() {
    if (!toggling) return;
    setBusy(true);
    try {
      await api(`/api/users/${toggling.id}`, { method: "PUT", json: { isActive: !toggling.isActive } });
      toast.success(toggling.isActive ? "User deactivated" : "User activated");
      setToggling(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-3 flex justify-end">
        <button className="btn-primary" onClick={() => open("new")}>+ Add User</button>
      </div>

      {users === null ? (
        <Spinner />
      ) : users.length === 0 ? (
        <div className="card"><EmptyState icon="👥" title="No users" /></div>
      ) : (
        <ul className="card divide-y divide-gray-100">
          {users.map((u) => (
            <li key={u.id} className={`flex items-center justify-between gap-2 px-4 py-3 ${u.isActive ? "" : "bg-gray-50 opacity-70"}`}>
              <div className="min-w-0">
                <p className="truncate font-medium text-gray-900">
                  {u.name} {u.id === me.id && <span className="text-xs font-normal text-gray-500">(you)</span>}
                </p>
                <p className="truncate text-xs text-gray-500">
                  @{u.username} · {ROLE_LABELS[u.role]}
                  {u.subStore ? ` · ${u.subStore.name}` : ""}
                  {u.email ? ` · ${u.email}` : ""}
                </p>
                <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${u.isActive ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700"}`}>
                  {u.isActive ? "Active" : "Deactivated"}
                </span>
              </div>
              <div className="flex shrink-0">
                <button className="btn-icon" onClick={() => open(u)} aria-label={`Edit ${u.name}`}>✏️</button>
                {u.id !== me.id && (
                  <button className="btn-icon" onClick={() => setToggling(u)} aria-label={u.isActive ? `Deactivate ${u.name}` : `Activate ${u.name}`}>
                    {u.isActive ? "🚫" : "✅"}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <Modal title={editing === "new" ? "Add User" : "Edit User"} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="space-y-3">
            <div>
              <label className="label" htmlFor="u-name">Name *</label>
              <input id="u-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="u-user">Username *</label>
              <input id="u-user" className="input" autoCapitalize="none" value={form.username} disabled={editing !== "new"} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            </div>
            {editing === "new" && (
              <div>
                <label className="label" htmlFor="u-pass">Password *</label>
                <input id="u-pass" className="input" type="text" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 6 characters" />
              </div>
            )}
            <div>
              <label className="label" htmlFor="u-role">Role *</label>
              <select id="u-role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                {form.role === "SUPER_ADMIN" && "Full access, including users, settings and all branches."}
                {form.role === "MANAGER" && "Billing, customers, prescriptions, expenses and reports. No users or settings."}
                {form.role === "STAFF" && "Billing, customers, prescriptions and order status. No expenses, reports or settings."}
                {form.role === "SUB_STORE_STAFF" && "Same as Staff, but only sees records of their own sub-store."}
              </p>
            </div>
            {form.role === "SUB_STORE_STAFF" && (
              <div>
                <label className="label" htmlFor="u-store">Sub-store *</label>
                <select id="u-store" className="input" value={form.subStoreId} onChange={(e) => setForm({ ...form, subStoreId: e.target.value })}>
                  <option value="">Choose…</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                {stores.length === 0 && <p className="mt-1 text-xs text-amber-700">Add a sub-store first (Sub-Stores tab).</p>}
              </div>
            )}
            {usesEmail(form.role) && (
              <div>
                <label className="label" htmlFor="u-email">Email *</label>
                <input id="u-email" className="input" type="email" autoCapitalize="none" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@example.com" maxLength={120} />
                <p className="mt-1 text-xs text-gray-500">Used for &quot;Forgot password?&quot; on the login page.</p>
              </div>
            )}
            {!usesEmail(form.role) && <p className="text-xs text-gray-500">Staff don&apos;t need an email. If they forget their password, reset it below (or ask a Super Admin).</p>}
            {editing !== "new" && editing && (
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                <label className="label" htmlFor="u-reset">Reset password</label>
                <div className="flex gap-2">
                  <input id="u-reset" className="input" type="text" autoComplete="new-password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} placeholder="New password (at least 6 characters)" />
                  <button type="button" className="btn-secondary shrink-0" disabled={busy || resetPw.length < 6} onClick={resetPassword}>
                    Reset Password
                  </button>
                </div>
                <p className="mt-1 text-xs text-gray-500">Sets the new password straight away and signs this person out everywhere.</p>
              </div>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}

      {toggling && (
        <ConfirmDialog
          title={toggling.isActive ? "Deactivate user?" : "Activate user?"}
          message={
            toggling.isActive
              ? `${toggling.name} will be signed out and won't be able to log in. Their bills and history are kept.`
              : `${toggling.name} will be able to log in again.`
          }
          confirmLabel={toggling.isActive ? "Deactivate" : "Activate"}
          busy={busy}
          onConfirm={toggle}
          onCancel={() => setToggling(null)}
        />
      )}
    </>
  );
}
