"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { api } from "@/lib/api";
import { ConfirmDialog, Spinner } from "@/components/ui";
import { useToast } from "@/components/Toast";

type Settings = {
  canManageServer: boolean; // the shop owner sees the server info; managers don't
  serverHost?: string | null; // bare domain of the WhatsApp server (owner only)
  sessionId?: string; // owner only
  autoSend: boolean;
  autoSendStatus: boolean;
  configured: boolean;
  shopPhone: string | null;
  lowStockAlerts: boolean;
  alertPhone: string | null;
  annualReminderEnabled: boolean;
  annualReminderDays: number;
};
type Status = {
  connected: boolean;
  qr: string | null;
  loading: boolean;
  noSession: boolean;
  phone?: string | null;
  offline?: boolean;
  notConfigured?: boolean;
  error?: string;
};

const POLL_MS = 3000;
// After clicking "Start WhatsApp" we keep polling for GRACE_MS regardless of intermediate
// status values. During this window:
//   • { noSession: true }  — bridge hasn't registered the session yet, or stale credentials
//                            were just cleared; a fresh start is imminent.
//   • { offline: true }    — bridge is waking up (Render cold start); keep trying.
// 60 s is generous: Render cold starts are ≤ 30 s and startSession() usually generates a
// QR within 10 s on a good network.
const GRACE_MS = 60_000;

function Switch({ checked, onChange, title, hint }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3">
      <span>
        <span className="block font-medium text-gray-900">{title}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 cursor-pointer accent-indigo-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Settings → WhatsApp: connect the shop's own WhatsApp (through the cloud server), automatic messages, and a test. */
export default function WhatsAppPanel() {
  const toast = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [regenAsk, setRegenAsk] = useState(false); // "Regenerate Session ID?" warning
  const [autoSend, setAutoSend] = useState(false);
  const [autoSendStatus, setAutoSendStatus] = useState(false);
  const [lowStock, setLowStock] = useState(true);
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [annual, setAnnual] = useState(true);
  const [annualDays, setAnnualDays] = useState("365");
  const [savingAnnual, setSavingAnnual] = useState(false);
  const [saving, setSaving] = useState<"" | "auto" | "regen">("");
  const [busy, setBusy] = useState<"" | "start" | "disconnect" | "test">("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Timestamp (ms) of the last "Start WhatsApp" click; null once the QR or connection arrives.
  const startedAt = useRef<number | null>(null);

  const fill = useCallback((s: Settings) => {
    setSettings(s);
    setAutoSend(s.autoSend);
    setAutoSendStatus(s.autoSendStatus);
    setLowStock(s.lowStockAlerts);
    setAnnual(s.annualReminderEnabled);
    setAnnualDays(String(s.annualReminderDays));
  }, []);

  useEffect(() => {
    api<Settings>("/api/whatsapp")
      .then(fill)
      .catch((e) => toast.error((e as Error).message));
  }, [fill, toast]);

  const { mutate } = useSWRConfig();
  const lastConnected = useRef<boolean | null>(null);
  const refreshStatus = useCallback(async () => {
    try {
      const st = await api<Status>("/api/whatsapp/status?full=1");
      setStatus(st);
      // Once a QR appears or the phone is connected, the grace period is no longer needed.
      if (st.qr || st.connected) startedAt.current = null;
      // the banner / sidebar dot follow a connect or disconnect done here at once (not only at their next 2-minute check)
      if (lastConnected.current !== st.connected) {
        lastConnected.current = st.connected;
        mutate("/api/app-state");
      }
    } catch {
      setStatus({ connected: false, qr: null, loading: false, noSession: false, offline: true });
    }
  }, [mutate]);

  // Look at the connection when the page opens (and after the server details are saved) ...
  const configured = settings?.configured ?? false;
  useEffect(() => {
    if (configured) refreshStatus();
    else setStatus(null);
  }, [configured, refreshStatus]);

  // ... and keep checking every few seconds while waiting for the QR scan / the connection.
  // During the grace period after clicking Start, keep polling even when:
  //   • noSession: true  — bridge clearing stale credentials, fresh start is about to fire
  //   • offline: true    — bridge is waking up (cold start); we want auto-recover
  const inGrace = !!(startedAt.current && Date.now() - startedAt.current < GRACE_MS);
  const waiting = !!status && !status.connected && !status.notConfigured &&
    (!status.noSession || inGrace) &&
    (!status.offline || inGrace);
  useEffect(() => {
    if (!waiting) return;
    timer.current = setTimeout(refreshStatus, POLL_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [waiting, status, refreshStatus]);

  /** "Regenerate": a new Session ID; WhatsApp has to be linked again (scan the QR code) */
  async function regenerate() {
    setSaving("regen");
    try {
      fill(await api<Settings>("/api/whatsapp", { method: "PUT", json: { regenerateSessionId: true } }));
      setRegenAsk(false);
      toast.success("New Session ID created. Scan the QR code to link WhatsApp again.");
      await refreshStatus();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving("");
    }
  }

  async function saveAuto(e: React.FormEvent) {
    e.preventDefault();
    setSaving("auto");
    try {
      fill(await api<Settings>("/api/whatsapp", { method: "PUT", json: { autoSend, autoSendStatus } }));
      toast.success("Auto-send settings saved");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving("");
    }
  }

  /** The low-stock switch saves straight away (PUT /api/settings) */
  async function toggleLowStock(on: boolean) {
    setLowStock(on);
    setSavingAlerts(true);
    try {
      await api("/api/settings", { method: "PUT", json: { lowStockAlerts: on } });
      toast.success(on ? "Low stock alerts are on" : "Low stock alerts are off");
    } catch (err) {
      setLowStock(!on);
      toast.error((err as Error).message);
    } finally {
      setSavingAlerts(false);
    }
  }

  /** Annual checkup reminders: the switch saves straight away, the number of days with "Save" */
  async function saveAnnual(json: { annualReminderEnabled?: boolean; annualReminderDays?: number }, done: string) {
    setSavingAnnual(true);
    try {
      await api("/api/settings", { method: "PUT", json });
      toast.success(done);
    } catch (err) {
      toast.error((err as Error).message);
      return false;
    } finally {
      setSavingAnnual(false);
    }
    return true;
  }
  async function toggleAnnual(on: boolean) {
    setAnnual(on);
    if (!(await saveAnnual({ annualReminderEnabled: on }, on ? "Reminder list is on" : "Reminder list is off"))) setAnnual(!on);
  }
  async function saveAnnualDays() {
    const d = Number(annualDays);
    if (!Number.isInteger(d) || d < 180 || d > 730) return toast.error("Enter a whole number of days between 180 and 730");
    await saveAnnual({ annualReminderDays: d }, "Reminder timing saved");
  }

  async function start() {
    setBusy("start");
    // Open the grace window and show the spinner immediately — before any HTTP round-trip.
    // If we wait for the API response first, the user sees the button stuck on "Starting…"
    // with no visual feedback while the bridge wakes up or clears stale credentials.
    startedAt.current = Date.now();
    setStatus({ connected: false, qr: null, loading: true, noSession: false });
    try {
      // The start route now returns { loading: true } hardcoded, so we don't need its return
      // value. Fire-and-forget: polling (already started by the status above) will show the QR.
      await api("/api/whatsapp/start", { method: "POST" });
    } catch {
      // Do NOT clear startedAt.current here. The bridge may have received the start request
      // successfully even if the HTTP call timed out (e.g. Render cold start). The grace
      // period keeps polling alive so the QR appears as soon as the bridge is ready.
    } finally {
      setBusy("");
    }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect WhatsApp? Customers will stop getting messages until you scan the QR code again.")) return;
    setBusy("disconnect");
    try {
      await api("/api/whatsapp/session", { method: "DELETE" });
      toast.success("WhatsApp disconnected");
      await refreshStatus();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function sendTest() {
    setBusy("test");
    try {
      await api("/api/whatsapp/test", { method: "POST" });
      toast.success("Test message sent to your shop's WhatsApp number ✅");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!settings) return <Spinner />;

  return (
    <div className="space-y-4">
      {/* 1 — connection: the owner also sees which server / Session ID is used (read-only); everyone can link WhatsApp */}
      <div className="card space-y-4 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-gray-900">1. WhatsApp connection</h2>
          <p className="text-xs text-gray-500">Messages are sent from your shop&apos;s own WhatsApp number. Scan the QR code once to link it.</p>
        </div>

        {settings.canManageServer && (
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-sm" aria-label="WhatsApp server">
            <p className="font-semibold text-gray-900">{settings.configured ? "🟢" : "🔴"} WhatsApp Server</p>
            {settings.configured ? (
              <p className="mt-1 text-gray-700">Connected to: <span className="font-medium">{settings.serverHost}</span></p>
            ) : (
              <p className="mt-1 text-red-700"><b>WhatsApp server not configured.</b> <code>WHATSAPP_SERVER_URL</code> and <code>WHATSAPP_API_KEY</code> are missing on the server.</p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-700">
              <span>Session ID: <span className="font-mono font-medium" data-testid="session-id">{settings.sessionId}</span></span>
              <button type="button" className="text-xs font-semibold text-indigo-600 hover:underline" onClick={() => navigator.clipboard?.writeText(settings.sessionId ?? "").then(() => toast.success("Session ID copied"), () => toast.error("Could not copy"))}>Copy</button>
              <button type="button" className="text-xs font-medium text-gray-500 hover:text-red-600 hover:underline" onClick={() => setRegenAsk(true)}>Regenerate</button>
            </div>
            <p className="mt-2 text-xs text-gray-500">To change the server, update the <code>WHATSAPP_SERVER_URL</code> environment variable on Vercel.</p>
          </div>
        )}

        {!settings.configured && !settings.canManageServer && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800"><b>WhatsApp server not configured.</b> Please ask the shop owner.</p>}

        {/* connection status */}
        {settings.configured && (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4" aria-live="polite">
            {!status ? (
              <Spinner className="py-2" />
            ) : status.offline ? (
              <div>
                <p className="font-medium text-red-700">🔴 WhatsApp server offline.</p>
                {status.error && <p className="mt-1 text-sm text-red-600">{status.error}</p>}
                <p className="mt-1 text-xs text-gray-500">Free servers sleep when unused and can take up to a minute to wake up.</p>
                <button type="button" className="btn-secondary mt-3" onClick={refreshStatus}>Try again</button>
              </div>
            ) : status.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-green-700">✓ WhatsApp Connected</p>
                  {status.phone && <p className="text-sm text-gray-600">+{status.phone}</p>}
                </div>
                <button type="button" className="btn-danger" onClick={disconnect} disabled={busy === "disconnect"}>
                  {busy === "disconnect" ? "Please wait…" : "Disconnect"}
                </button>
              </div>
            ) : status.qr ? (
              <div className="text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={status.qr} alt="WhatsApp QR code to scan" className="mx-auto h-56 w-56 rounded bg-white p-2" />
                <p className="mt-3 text-sm text-gray-700">Open WhatsApp → tap ⋮ Menu → Linked Devices → Link a Device → scan this QR code</p>
                <button type="button" className="btn-secondary mt-3" onClick={refreshStatus}>Refresh QR</button>
              </div>
            ) : status.loading || (status.noSession && inGrace) ? (
              // Show spinner while: (a) bridge reports loading, or (b) noSession during grace
              // (bridge is clearing stale credentials and is about to restart).
              <div className="flex items-center justify-center gap-3 py-2 text-gray-600" role="status">
                <div className="h-6 w-6 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
                Connecting…
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-gray-700">WhatsApp isn&apos;t linked yet.</p>
                <button type="button" className="btn-primary" onClick={start} disabled={busy === "start"}>
                  {busy === "start" ? "Starting…" : "Start WhatsApp"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2 — automatic messages */}
      <form onSubmit={saveAuto} className="card space-y-3 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-gray-900">2. Auto-send</h2>
          <p className="text-xs text-gray-500">Only customers with a mobile number on the bill get a message. WhatsApp being offline never stops a bill from being saved.</p>
        </div>
        <Switch checked={autoSend} onChange={setAutoSend} title="Auto-send WhatsApp when new bill is created" />
        <Switch checked={autoSendStatus} onChange={setAutoSendStatus} title="Auto-send WhatsApp when order status changes" />
        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={saving === "auto"}>{saving === "auto" ? "Saving…" : "Save"}</button>
        </div>
      </form>

      {/* Low stock alerts */}
      <div className="card space-y-2 p-4 sm:p-5" aria-label="Low stock alerts">
        <Switch
          checked={lowStock}
          onChange={toggleLowStock}
          title="Low Stock WhatsApp Alerts"
          hint="Get WhatsApp message when product stock falls to alert level"
        />
        <p className="text-xs text-gray-500">
          Set each product&apos;s <b>Low Stock Alert Level</b> in Stock (0 = no alerts for it). The message goes to {settings.alertPhone ? <b>{settings.alertPhone}</b> : "the owner's phone (add your shop phone in Settings → Shop)"}, once when stock reaches the level and once when it runs out.
          {savingAlerts ? " Saving…" : ""}
        </p>
      </div>

      {/* Annual eye checkup reminders */}
      <div className="card space-y-3 p-4 sm:p-5" aria-label="Annual eye checkup reminders">
        <h2 className="font-semibold text-gray-900">Annual Eye Checkup Reminders</h2>
        <Switch
          checked={annual}
          onChange={toggleAnnual}
          title="Show annual checkup reminder list"
          hint="Show customers due for annual eye checkup in the Reminders page. Your team can then send WhatsApp manually from that page."
        />
        {annual && (
          <div className="rounded-lg bg-gray-50 p-3">
            <label className="label" htmlFor="annual-days">Show customers after</label>
            <div className="flex flex-wrap items-center gap-2">
              <input id="annual-days" className="input w-28 text-right" type="number" inputMode="numeric" min={180} max={730} step={1} value={annualDays} onChange={(e) => setAnnualDays(e.target.value)} />
              <span className="text-sm text-gray-700">days since last visit</span>
              <button type="button" className="btn-secondary" disabled={savingAnnual} onClick={saveAnnualDays}>{savingAnnual ? "Saving…" : "Save"}</button>
            </div>
            <p className="mt-1 text-xs text-gray-500">Recommended: 365 days (1 year), between 180 and 730. This is the starting value on the Reminders page, where you can still change it.</p>
          </div>
        )}
        {!settings.configured && <p className="text-xs text-amber-700">WhatsApp has to be set up before reminders can be sent from the Reminders page.</p>}
      </div>

      {/* 3 — test */}
      <div className="card space-y-3 p-4 sm:p-5">
        <div>
          <h2 className="font-semibold text-gray-900">3. Test</h2>
          <p className="text-xs text-gray-500">
            Sends a message to your shop's own phone number{settings.shopPhone ? ` (${settings.shopPhone})` : " — add it in Settings → Shop first"}.
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={sendTest} disabled={busy === "test" || !settings.configured}>
          {busy === "test" ? "Sending…" : "Send Test Message"}
        </button>
        {!settings.configured && <p className="text-xs text-gray-500">WhatsApp isn&apos;t set up on the server yet.</p>}
      </div>
      {regenAsk && (
        <ConfirmDialog
          title="Regenerate Session ID?"
          message="Only regenerate if you need to re-scan the WhatsApp QR code. Your existing WhatsApp connection will disconnect, and customers get no messages until you scan again."
          confirmLabel="Regenerate"
          busy={saving === "regen"}
          onConfirm={regenerate}
          onCancel={() => setRegenAsk(false)}
        />
      )}
    </div>
  );
}
