"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { hasExpiry } from "@/lib/subscriptionDates";
import { DEPLOY_IN_PROGRESS, DEPLOY_STEP_LABEL, statusBadge, type ClientRow, type DeploymentStatus } from "@/lib/clientTypes";
import { ConfirmDialog, EmptyState, Modal, PageHeader } from "@/components/ui";
import { RowsSkeleton } from "@/components/Skeleton";
import { fresh } from "@/lib/swr";
import { useToast } from "@/components/Toast";

export default function ClientsPage() {
  const toast = useToast();
  const [suspending, setSuspending] = useState<ClientRow | null>(null);
  const [dateFor, setDateFor] = useState<{ client: ClientRow; activate: boolean } | null>(null);
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [deployAsk, setDeployAsk] = useState<ClientRow | null>(null); // "Deploy?" confirmation
  const [tearAsk, setTearAsk] = useState<ClientRow | null>(null); // teardown: the client's name must be typed
  const [typed, setTyped] = useState("");
  const [resetAsk, setResetAsk] = useState<ClientRow | null>(null); // "email the owner a reset link?" confirmation
  const [login, setLogin] = useState<{ shop: string; username: string; password: string } | null>(null); // first login, shown once

  // The list comes from our own database only (no Vercel / Prisma calls) and is cached (SWR): opening the page again shows
  // the last list at once and refreshes it quietly.
  const { data, error, mutate } = useSWR<ClientRow[]>("/api/admin/clients");
  const clients = data ?? (error ? [] : undefined);
  useEffect(() => {
    if (error) toast.error((error as Error).message);
  }, [error, toast]);
  const load = () => mutate(fresh<ClientRow[]>("/api/admin/clients"), { revalidate: false });
  const setClients = (fn: (list: ClientRow[] | undefined) => ClientRow[] | undefined) => mutate(fn, { revalidate: false });

  async function update(c: ClientRow, json: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      await api(`/api/admin/clients/${c.id}`, { method: "PUT", json });
      toast.success(done);
      setSuspending(null);
      setDateFor(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Asks the server for one client's deployment status (this is the only thing here that can reach Vercel, and only for a
  // deployment that is in progress).
  type DeployState = { deploymentStatus: DeploymentStatus; deploymentUrl: string; deployedAt: string | null; deploymentError: string | null };
  async function checkStatus(id: string, quiet = true) {
    try {
      const st = await api<DeployState>(`/api/admin/clients/${id}/deploy/status`);
      setClients((list) => list && list.map((c) => (c.id === id ? { ...c, ...st } : c)));
      if (st.deploymentStatus === "LIVE") toast.success("Deployment is live");
      else if (st.deploymentStatus === "FAILED") toast.error(st.deploymentError || "Deployment failed");
      else if (!quiet) toast.success(`Status: ${DEPLOY_STEP_LABEL[st.deploymentStatus] ?? st.deploymentStatus}`);
    } catch (e) {
      if (!quiet) toast.error((e as Error).message);
    }
  }

  // While a deployment is running the page checks it for you: one check at a time (a slow answer never lets requests pile
  // up), every 5 s at first, then every 15 s, and it gives up after 30 minutes (use "Check status" after that).
  const running = clients?.filter((c) => c.deploymentStatus && DEPLOY_IN_PROGRESS.includes(c.deploymentStatus)).map((c) => c.id).join(",") ?? "";
  useEffect(() => {
    if (!running) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const startedAt = Date.now();
    const loop = async (n: number) => {
      if (stopped || Date.now() - startedAt > 30 * 60_000) return;
      for (const id of running.split(",")) {
        if (stopped) return;
        await checkStatus(id);
      }
      timer = setTimeout(() => loop(n + 1), n < 24 ? 5000 : 15000);
    };
    timer = setTimeout(() => loop(0), 5000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  async function deploy(c: ClientRow) {
    setBusy(true);
    try {
      const r = await api<{ adminLogin: { username: string; password: string }; warnings?: string[] }>(`/api/admin/clients/${c.id}/deploy`, { method: "POST" });
      setLogin({ shop: c.shopName, ...r.adminLogin });
      r.warnings?.forEach((w) => toast.error(w));
      setDeployAsk(null);
      setClients((list) => list && list.map((x) => (x.id === c.id ? { ...x, deploymentStatus: "CREATING_DB", deploymentError: null } : x)));
    } catch (e) {
      toast.error((e as Error).message);
      setDeployAsk(null);
    } finally {
      setBusy(false);
    }
  }

  async function resetOwnerPassword(c: ClientRow) {
    setBusy(true);
    try {
      const r = await api<{ to: string; emailConfigured: boolean }>(`/api/admin/clients/${c.id}/reset-password`, { method: "POST" });
      if (r.emailConfigured) toast.success(`Reset link emailed to ${r.to}`);
      else toast.error(`${c.shopName}'s app has no email service set up (RESEND_API_KEY), so nothing was sent.`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setResetAsk(null);
    }
  }

  async function teardown(c: ClientRow) {
    setBusy(true);
    try {
      await api(`/api/admin/clients/${c.id}/deploy`, { method: "DELETE" });
      toast.success(`${c.shopName}: database and project deleted`);
      setTearAsk(null);
      setTyped("");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  const Spin = () => <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-amber-600 border-t-transparent" aria-hidden />;
  const deployBadge = (c: ClientRow) => {
    const st = c.deploymentStatus ?? "NOT_DEPLOYED";
    if (DEPLOY_IN_PROGRESS.includes(st)) return <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800" title={DEPLOY_STEP_LABEL[st]}><Spin />Deploying…</span>;
    if (st === "LIVE") return <span className="whitespace-nowrap rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800">Live</span>;
    if (st === "FAILED") return <span className="whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800" title={c.deploymentError ?? undefined}>Failed</span>;
    return <span className="whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700">Not deployed</span>;
  };
  const deployActions = (c: ClientRow) => {
    const st = c.deploymentStatus ?? "NOT_DEPLOYED";
    if (DEPLOY_IN_PROGRESS.includes(st))
      return (
        <div className="text-xs text-gray-500">
          {DEPLOY_STEP_LABEL[st]}{" "}
          <button className="font-semibold text-indigo-600 hover:underline" onClick={() => checkStatus(c.id, false)}>Check status</button>
        </div>
      );
    if (st === "LIVE")
      return (
        <div className="flex items-center gap-x-3 whitespace-nowrap text-sm font-medium">
          {c.deploymentUrl ? <a href={c.deploymentUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-600 hover:underline">🔗 Open</a> : <span className="text-gray-400">No address yet</span>}
          <button className="text-red-600 hover:underline" onClick={() => { setTearAsk(c); setTyped(""); }}>🗑 Teardown</button>
        </div>
      );
    return (
      <div className="text-sm font-medium">
        <button className="whitespace-nowrap text-indigo-600 hover:underline" onClick={() => setDeployAsk(c)}>🚀 Deploy</button>
        {st === "FAILED" && c.deploymentError && <p className="mt-0.5 max-w-xs whitespace-normal text-xs font-normal text-red-600">{c.deploymentError}</p>}
      </div>
    );
  };

  // Activate: straight away, unless the subscription has ended (then a new expiry date is needed first)
  function activate(c: ClientRow) {
    if (c.daysLeft === 0) {
      setDateFor({ client: c, activate: true });
      setDate("");
    } else update(c, { status: "ACTIVE" }, `${c.shopName} activated`);
  }

  const actions = (c: ClientRow) => (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm font-medium">
      <Link href={`/admin/clients/${c.id}`} className="text-indigo-600 hover:underline">View</Link>
      {c.deploymentUrl && <button className="text-gray-700 hover:underline" onClick={() => setResetAsk(c)}>Reset Password</button>}
      {c.status === "SUSPENDED" || c.effectiveStatus === "EXPIRED" ? (
        <button className="text-green-700 hover:underline" onClick={() => activate(c)}>Activate</button>
      ) : (
        <button className="text-red-600 hover:underline" onClick={() => setSuspending(c)}>Suspend</button>
      )}
      {/* plans are not used: only older clients that still have a real expiry date can be edited */}
      {hasExpiry(c.endDate) && (
        <button
          className="text-indigo-600 hover:underline"
          onClick={() => {
            setDateFor({ client: c, activate: false });
            setDate(c.endDate);
          }}
        >
          Edit Expiry
        </button>
      )}
    </div>
  );

  return (
    <>
      <PageHeader title="Clients">
        <Link href="/admin/clients/new" className="btn-primary">+ New Client</Link>
      </PageHeader>

      {clients === undefined ? (
        <RowsSkeleton rows={6} cols={7} />
      ) : clients.length === 0 ? (
        <div className="card">
          <EmptyState icon="🏢" title="No clients yet" hint="Add each shop you deploy OptiBill for, to track its subscription." action={<Link href="/admin/clients/new" className="btn-primary">+ New Client</Link>} />
        </div>
      ) : (
        <>
          <ul className="space-y-2 md:hidden">
            {clients.map((c) => {
              const b = statusBadge(c);
              return (
                <li key={c.id} className="card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{c.shopName}</p>
                      <p className="text-sm text-gray-600">{c.ownerName} · {c.ownerPhone}</p>
                      {hasExpiry(c.endDate) && <p className="text-xs text-gray-500">expires {formatDate(c.endDate)}</p>}
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span>
                  </div>
                  <div className="mt-3">{actions(c)}</div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                    {deployBadge(c)}
                    {deployActions(c)}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="th">Shop Name</th>
                  <th className="th">Owner</th>
                  <th className="th">Phone</th>
                  <th className="th">Expiry</th>
                  <th className="th">Status</th>
                  <th className="th">Deployment</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {clients.map((c) => {
                  const b = statusBadge(c);
                  return (
                    <tr key={c.id} className="hover:bg-gray-50">
                      <td className="td font-medium text-gray-900">{c.shopName}</td>
                      <td className="td">{c.ownerName}</td>
                      <td className="td">{c.ownerPhone}</td>
                      <td className="td whitespace-nowrap">{hasExpiry(c.endDate) ? formatDate(c.endDate) : <span className="text-gray-400">—</span>}</td>
                      <td className="td"><span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span></td>
                      <td className="td">
                        <div className="space-y-1">
                          {deployBadge(c)}
                          {deployActions(c)}
                        </div>
                      </td>
                      <td className="td">{actions(c)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {deployAsk && (
        <ConfirmDialog
          title="Deploy this client?"
          message={`This creates a new database and a new Vercel project for ${deployAsk.shopName} (its own web address). It takes a few minutes. You will see their first login once, so be ready to copy it.`}
          confirmLabel="Deploy"
          busy={busy}
          onConfirm={() => deploy(deployAsk)}
          onCancel={() => setDeployAsk(null)}
        />
      )}

      {login && (
        <Modal title={`${login.shop}: first login`} onClose={() => setLogin(null)}>
          <p className="mb-3 text-sm text-gray-600">Deployment has started. This is the owner&apos;s first login. <b>It is shown only once</b> and is not stored, so copy it now. (They can change it in Settings → Users, or use &quot;Forgot password&quot; with the email on file.)</p>
          <div className="space-y-1 rounded-lg bg-gray-50 p-3 font-mono text-sm">
            <p>Username: <b>{login.username}</b></p>
            <p>Password: <b>{login.password}</b></p>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => navigator.clipboard?.writeText(`Username: ${login.username}\nPassword: ${login.password}`).then(() => toast.success("Copied"))}>Copy</button>
            <button className="btn-primary" onClick={() => setLogin(null)}>Done</button>
          </div>
        </Modal>
      )}

      {resetAsk && (
        <ConfirmDialog
          title="Reset the owner's password?"
          message={`Email a password reset link to the owner of ${resetAsk.shopName} (${resetAsk.ownerEmail}). They choose their own new password.`}
          confirmLabel="Send link"
          busy={busy}
          onConfirm={() => resetOwnerPassword(resetAsk)}
          onCancel={() => setResetAsk(null)}
        />
      )}

      {tearAsk && (
        <Modal title="Teardown deployment?" onClose={() => setTearAsk(null)}>
          <p className="text-sm text-gray-700">
            This permanently deletes <b>{tearAsk.shopName}</b>&apos;s database (<b>all their bills, customers and prescriptions</b>) and their Vercel project. It cannot be undone.
          </p>
          <label className="label mt-3" htmlFor="tear-name">Type <b>{tearAsk.shopName}</b> to confirm</label>
          <input id="tear-name" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
          <div className="mt-4 flex justify-end gap-2">
            <button className="btn-secondary" onClick={() => setTearAsk(null)} disabled={busy}>Cancel</button>
            <button className="btn-danger" disabled={busy || typed !== tearAsk.shopName} onClick={() => teardown(tearAsk)}>{busy ? "Deleting…" : "Teardown"}</button>
          </div>
        </Modal>
      )}

      {suspending && (
        <ConfirmDialog
          title="Suspend client?"
          message={`${suspending.shopName} will be locked out of OptiBill until you activate it again.`}
          confirmLabel="Suspend"
          busy={busy}
          onConfirm={() => update(suspending, { status: "SUSPENDED" }, `${suspending.shopName} suspended`)}
          onCancel={() => setSuspending(null)}
        />
      )}

      {dateFor && (
        <Modal title={dateFor.activate ? `Activate ${dateFor.client.shopName}` : `Edit expiry — ${dateFor.client.shopName}`} onClose={() => setDateFor(null)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!date) return toast.error("Choose a date");
              update(dateFor.client, dateFor.activate ? { endDate: date, status: "ACTIVE" } : { endDate: date }, "Expiry updated");
            }}
          >
            {dateFor.activate && <p className="text-sm text-gray-600">This subscription has ended. Choose the new last valid day to activate it.</p>}
            <div>
              <label className="label" htmlFor="exp-date">Subscription ends on (last valid day)</label>
              <input id="exp-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} autoFocus />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-secondary" onClick={() => setDateFor(null)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
