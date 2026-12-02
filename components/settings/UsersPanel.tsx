"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ASSIGNABLE_ROLES, ROLE_LABELS, type Role } from "@/lib/roles";
import type { UserRow } from "@/lib/types";
import { ConfirmDialog, EmptyState, Modal, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { PERMISSION_GROUPS, PERMISSION_KEYS, hasCustomPermissions, hasPermission, resolvePermissions, roleDefaults, type PermissionMap } from "@/lib/permissions";

const blank = { name: "", username: "", email: "", password: "", role: "STAFF" as Role, isActive: true, customize: false, perms: roleDefaults("STAFF") as PermissionMap };

/** Managers sign in with an email, so "Forgot password" can reach them (Staff don't need one). */
const usesEmail = (r: Role) => r === "SUPER_ADMIN" || r === "MANAGER";

const ROLE_BADGE: Record<Role, string> = {
  MASTER_ADMIN: "bg-purple-100 text-purple-800",
  SUPER_ADMIN: "bg-purple-100 text-purple-800",
  MANAGER: "bg-blue-100 text-blue-800",
  STAFF: "bg-gray-100 text-gray-700",
};

export default function UsersPanel() {
  const toast = useToast();
  const me = useUser();
  const isMaster = me.role === "MASTER_ADMIN";
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [editing, setEditing] = useState<UserRow | "new" | null>(null);
  const [toggling, setToggling] = useState<UserRow | null>(null);
  const [deleting, setDeleting] = useState<UserRow | null>(null);
  const [resetting, setResetting] = useState<UserRow | null>(null); // "email a password reset link?" confirmation
  const [form, setForm] = useState(blank);
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setUsers(await api<UserRow[]>("/api/users"));
    } catch (e) {
      toast.error((e as Error).message);
      setUsers([]);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  // A shop owner creates Managers and Staff. Another Super Admin is not offered.
  const editingSelf = editing !== null && editing !== "new" && editing.id === me.id;
  const editingSuper = editing !== null && editing !== "new" && editing.role === "SUPER_ADMIN";
  const roleOptions: Role[] = ASSIGNABLE_ROLES.filter((r) => (r === "SUPER_ADMIN" ? isMaster || editingSuper : true));
  // Super Admin accounts (the owner's own, others) are not managed by a shop owner, except editing yourself
  const manageable = (u: UserRow) => isMaster || u.role !== "SUPER_ADMIN" || u.id === me.id;

  function open(u: UserRow | "new") {
    setEditing(u);
    setError("");
    setShowPw(false);
    setForm(u === "new" ? blank : { name: u.name, username: u.username, email: u.email ?? "", password: "", role: u.role, isActive: u.isActive, customize: hasCustomPermissions(u.permissions), perms: resolvePermissions(u.role, u.permissions) });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError("Name is required");
    if (editing === "new" && !form.username.trim()) return setError("Username is required");
    if (editing === "new" && form.password.length < 6) return setError("Password must be at least 6 characters");
    if (editing !== "new" && form.password !== "" && form.password.length < 6) return setError("The new password must be at least 6 characters (or leave it blank to keep the current one)");
    if (usesEmail(form.role) && !form.email.trim()) return setError("Email is required for Managers");
    setBusy(true);
    setError("");
    try {
      const body = {
        name: form.name,
        role: form.role,
        email: usesEmail(form.role) ? form.email : "",
        isActive: form.isActive,
        // null = the role's defaults; a customised set that equals the defaults is also just the defaults
        permissions: form.role !== "SUPER_ADMIN" && form.customize && PERMISSION_KEYS.some((k) => form.perms[k] !== roleDefaults(form.role)[k]) ? form.perms : null,
        ...(form.password ? { password: form.password } : {}), // blank on edit = keep the current password
      };
      if (editing === "new") await api("/api/users", { method: "POST", json: { ...body, username: form.username } });
      else if (editing) await api(`/api/users/${editing.id}`, { method: "PUT", json: body });
      toast.success(editing === "new" ? "User added" : "User saved");
      setEditing(null);
      await load();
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
      toast.success(toggling.isActive ? `${toggling.name} disabled` : `${toggling.name} enabled`);
      setToggling(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Emails the user a single-use link to choose their own new password */
  async function sendReset() {
    if (!resetting) return;
    setBusy(true);
    try {
      const r = await api<{ to: string; emailConfigured: boolean }>(`/api/settings/users/${resetting.id}/send-reset`, { method: "POST" });
      if (r.emailConfigured) toast.success(`Reset link sent to ${r.to}`);
      else toast.error("Email is not set up on this server (RESEND_API_KEY), so nothing was sent.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
      setResetting(null);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/settings/users/${deleting.id}`, { method: "DELETE" });
      toast.success(`${deleting.name} removed`);
      setDeleting(null);
      await load();
    } catch (err) {
      toast.error((err as Error).message);
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  }

  const Actions = ({ u }: { u: UserRow }) =>
    !manageable(u) ? (
      <span className="text-xs text-gray-400">—</span>
    ) : (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button className="whitespace-nowrap text-sm font-medium text-indigo-600 hover:underline" onClick={() => open(u)} aria-label={`Edit ${u.name}`}>Edit</button>
        {u.id !== me.id && (
          <>
            {u.email && u.isActive && (
              <button className="whitespace-nowrap text-sm font-medium text-gray-700 hover:underline" onClick={() => setResetting(u)} aria-label={`Reset password for ${u.name}`}>Reset Password</button>
            )}
            <button className="whitespace-nowrap text-sm font-medium text-gray-700 hover:underline" onClick={() => setToggling(u)} aria-label={u.isActive ? `Disable ${u.name}` : `Enable ${u.name}`}>
              {u.isActive ? "Disable" : "Enable"}
            </button>
            <button className="whitespace-nowrap text-sm font-medium text-red-600 hover:underline" onClick={() => setDeleting(u)} aria-label={`Delete ${u.name}`}>🗑️ Delete</button>
          </>
        )}
      </div>
    );
  const RoleBadge = ({ u }: { u: UserRow }) => (
    <>
      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${ROLE_BADGE[u.role]}`}>{ROLE_LABELS[u.role]}</span>
      {u.role !== "SUPER_ADMIN" && hasCustomPermissions(u.permissions) && (
        <span className="ml-1.5 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800" title="This user's permissions differ from the role's defaults">Customized ✎</span>
      )}
    </>
  );
  const StatusBadge = ({ u }: { u: UserRow }) => <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${u.isActive ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700"}`}>{u.isActive ? "Active" : "Inactive"}</span>;
  const Name = ({ u }: { u: UserRow }) => (
    <>
      <span className="font-medium text-gray-900">{u.name}</span>
      {u.id === me.id && <span className="ml-1 text-xs text-gray-500">(you)</span>}
      {!u.isActive && <span className="ml-2 whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-bold uppercase text-red-700">Disabled</span>}
    </>
  );
  const Login = ({ u }: { u: UserRow }) => (
    <>
      <span>{u.username}</span>
      {u.email && <span className="block text-xs text-gray-500">{u.email}</span>}
    </>
  );

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-gray-600">Create and manage your shop&apos;s staff accounts.</p>
        <button className="btn-primary shrink-0" onClick={() => open("new")}>+ Add User</button>
      </div>

      {users === null ? (
        <Spinner />
      ) : users.length === 0 ? (
        <div className="card"><EmptyState icon="👥" title="No users" /></div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {users.map((u) => (
              <li key={u.id} className={`card p-4 ${u.isActive ? "" : "bg-gray-50"}`}>
                <p><Name u={u} /></p>
                <p className="text-sm text-gray-700"><Login u={u} /></p>
                <div className="mt-2 flex items-center gap-2"><RoleBadge u={u} /><StatusBadge u={u} /></div>
                <div className="mt-3 border-t border-gray-100 pt-2"><Actions u={u} /></div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Name</th>
                  <th className="th">Username / Email</th>
                  <th className="th">Role</th>
                  <th className="th">Status</th>
                  <th className="th">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {users.map((u) => (
                  <tr key={u.id} className={u.isActive ? "hover:bg-gray-50" : "bg-gray-50 text-gray-500"}>
                    <td className="td"><Name u={u} /></td>
                    <td className="td"><Login u={u} /></td>
                    <td className="td"><RoleBadge u={u} /></td>
                    <td className="td"><StatusBadge u={u} /></td>
                    <td className="td"><Actions u={u} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <Modal title={editing === "new" ? "Add User" : "Edit User"} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="space-y-3">
            <div>
              <label className="label" htmlFor="u-name">Full Name *</label>
              <input id="u-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div>
              <label className="label" htmlFor="u-user">Username *</label>
              <input id="u-user" className="input" autoCapitalize="none" value={form.username} disabled={editing !== "new"} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              {editing !== "new" && <p className="mt-1 text-xs text-gray-500">The username can&apos;t be changed.</p>}
            </div>
            <div>
              <label className="label" htmlFor="u-pass">{editing === "new" ? "Password *" : "New password"}</label>
              <div className="flex gap-2">
                <input id="u-pass" className="input" type={showPw ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder={editing === "new" ? "At least 6 characters" : "Leave blank to keep the current password"} />
                <button type="button" className="btn-secondary shrink-0" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw}>{showPw ? "Hide" : "Show"}</button>
              </div>
              {editing !== "new" && <p className="mt-1 text-xs text-gray-500">A new password signs this person out everywhere.</p>}
            </div>
            <div>
              <label className="label" htmlFor="u-role">Role *</label>
              <select id="u-role" className="input" value={form.role} disabled={editingSelf} onChange={(e) => { const role = e.target.value as Role; setForm({ ...form, role, perms: roleDefaults(role) }); }}>
                {roleOptions.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
              {editingSelf ? (
                <p className="mt-1 text-xs text-gray-500">You can&apos;t change your own role.</p>
              ) : form.role === "SUPER_ADMIN" ? (
                <p className="mt-1 text-xs text-gray-500">Full access, including users and settings.</p>
              ) : (
                // what each role can do, side by side, with the chosen one highlighted
                <ul className="mt-2 space-y-1.5 text-xs text-gray-600" aria-label="What each role can do">
                  <li className={`rounded-lg border px-3 py-2 ${form.role === "MANAGER" ? "border-indigo-300 bg-indigo-50 text-indigo-900" : "border-gray-200"}`}>
                    <b>Manager</b> — everything except managing users, changing settings (apart from Tax / GST, alerts and WhatsApp), permanently deleting from the Recycle Bin and bulk data export.
                  </li>
                  <li className={`rounded-lg border px-3 py-2 ${form.role === "STAFF" ? "border-indigo-300 bg-indigo-50 text-indigo-900" : "border-gray-200"}`}>
                    <b>Staff</b> — can create and view bills and view customers; cannot edit or delete, and cannot open stock, reports or settings.
                  </li>
                </ul>
              )}
            </div>
            {form.role !== "SUPER_ADMIN" && (
              <fieldset className="rounded-lg border border-gray-200 p-3" aria-label="Permissions">
                <legend className="label px-1">Permissions</legend>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg bg-gray-100 p-1" role="group" aria-label="Permission mode">
                    <button type="button" aria-pressed={!form.customize} disabled={editingSelf} onClick={() => setForm({ ...form, customize: false, perms: roleDefaults(form.role) })} className={`rounded-md px-3 py-1.5 text-sm font-medium ${!form.customize ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}>Use Role Defaults</button>
                    <button type="button" aria-pressed={form.customize} disabled={editingSelf} onClick={() => setForm({ ...form, customize: true })} className={`rounded-md px-3 py-1.5 text-sm font-medium ${form.customize ? "bg-white text-indigo-700 shadow" : "text-gray-600"}`}>Customize</button>
                  </div>
                  {!form.customize && <span className="text-xs text-gray-500">The {ROLE_LABELS[form.role]} defaults apply.</span>}
                </div>
                {editingSelf && <p className="mt-1 text-xs text-gray-500">You can&apos;t change your own permissions.</p>}
                {form.customize && (
                  <div className="mt-3 space-y-3">
                    <p className="text-xs text-gray-500">Ticked boxes start from the {ROLE_LABELS[form.role]} defaults. Change any of them for this person only.</p>
                    {PERMISSION_GROUPS.map((g) => (
                      <div key={g.label} role="group" aria-label={g.label}>
                        <p className="mb-1 text-xs font-bold uppercase tracking-wide text-gray-500">{g.label}</p>
                        <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
                          {g.items.map((it) => {
                            const cannotGrant = !hasPermission(me, it.key); // someone without Super Admin can't hand out what they don't have
                            return (
                              <label key={it.key} className={`flex min-h-[36px] items-center gap-2 text-sm ${cannotGrant || editingSelf ? "opacity-50" : "cursor-pointer"}`} title={cannotGrant ? "You don't have this permission yourself" : undefined}>
                                <input type="checkbox" className="h-4 w-4 accent-indigo-600" checked={form.perms[it.key]} disabled={cannotGrant || editingSelf} onChange={(e) => setForm({ ...form, perms: { ...form.perms, [it.key]: e.target.checked } })} aria-label={it.label} />
                                {it.label}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            {form.role === "SUPER_ADMIN" && <p className="text-xs text-gray-500">Permissions: a Super Admin always has full access (not editable).</p>}
            {usesEmail(form.role) && (
              <div>
                <label className="label" htmlFor="u-email">Email *</label>
                <input id="u-email" className="input" type="email" autoCapitalize="none" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@example.com" maxLength={120} />
                <p className="mt-1 text-xs text-gray-500">Used for &quot;Forgot password?&quot; on the login page.</p>
              </div>
            )}
            <label className={`flex items-center gap-3 ${editingSelf ? "opacity-60" : "cursor-pointer"}`}>
              <input id="u-active" type="checkbox" role="switch" className="h-5 w-5 rounded border-gray-300 accent-indigo-600" checked={form.isActive} disabled={editingSelf} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              <span className="text-sm font-medium text-gray-800">Active <span className="font-normal text-gray-500">— a disabled user can&apos;t log in</span></span>
            </label>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}

      {toggling && (
        <ConfirmDialog
          title={toggling.isActive ? "Disable user?" : "Enable user?"}
          message={toggling.isActive ? `${toggling.name} will be signed out and won't be able to log in. Their bills and history are kept.` : `${toggling.name} will be able to log in again.`}
          confirmLabel={toggling.isActive ? "Disable" : "Enable"}
          busy={busy}
          onConfirm={toggle}
          onCancel={() => setToggling(null)}
        />
      )}

      {resetting && <ConfirmDialog title="Reset password?" message={`Send a password reset link to ${resetting.name} (${resetting.email})? They choose their own new password; you never see it.`} confirmLabel="Send link" busy={busy} onConfirm={sendReset} onCancel={() => setResetting(null)} />}
      {deleting && <ConfirmDialog title="Remove user?" message={`Remove ${deleting.name} from your team? They will lose all access immediately.`} confirmLabel="Remove" busy={busy} onConfirm={remove} onCancel={() => setDeleting(null)} />}
    </>
  );
}
