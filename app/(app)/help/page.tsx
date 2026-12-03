"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { fileToImageDataUrl } from "@/lib/imageUpload";
import { ISSUE_TYPES } from "@/lib/issueTypes";
import { PageHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";

// Static help, written in plain, simple English.
const FAQ: { q: string; a: string[] }[] = [
  { q: "How to create a bill", a: ["Tap “+ New Bill”.", "Type the customer's mobile number: if the customer is already saved, the name comes by itself. Otherwise type the name.", "Tap “+ Add Item”. Choose the Category (and Subcategory / Variant if you want), then type the description, quantity and price.", "Type how much money the customer paid now in Cash, UPI or Card. The balance is the money still to come.", "Tap “Save Bill”. The bill is saved and the customer gets a WhatsApp message with a link (if WhatsApp is connected)."] },
  { q: "How to add a customer", a: ["Go to Customers and tap “+ Add Customer”. Type the name and mobile number and save.", "You can also just make a bill with a name and a mobile number: the customer is saved by itself.", "Two people can use the same mobile number (for example a husband and wife). While billing, tap “Different person?” and type the other name."] },
  { q: "How to connect WhatsApp", a: ["Go to Settings → WhatsApp.", "Tap “Connect” and a QR code comes on the screen.", "On the shop's phone open WhatsApp → Linked devices → Link a device, and scan the QR code.", "When it shows “Connected”, bills and order updates go to your customers by themselves. If you see a red message at the top, WhatsApp is disconnected: connect it again."] },
  { q: "How to set up delivery", a: ["Go to Settings → Delivery and switch on “Offer home delivery”.", "Choose how you charge: one Fixed amount, a rate Per km, or Tiered (fixed zones, for example up to 5 km ₹50, beyond that ₹100).", "When an order is ready, the customer can ask for delivery from the tracking link. You will see the request on the bill and in the bell. Tap “Confirm delivery”, and later set the order to “Out for Delivery”."] },
  { q: "How to use the Recycle Bin", a: ["When you delete a bill, customer, stock item or other record, it goes to the Recycle Bin. It is not lost.", "Open Recycle Bin from the menu, find the item and tap Restore to bring it back.", "Items stay there for 30 days and are then removed for good. Only the owner can delete things forever."] },
  { q: "How to manage users and permissions", a: ["Go to Settings → Users and tap “+ Add User”. Give a name, username and a first password, and choose the role (Manager or Staff).", "Under Permissions keep “Use Role Defaults”, or tap “Customize” and tick exactly what this person may do.", "A new user must choose their own password when they first log in. To stop someone, tap Disable: they cannot log in but their old bills stay."] },
  { q: "How to reset a user's password", a: ["Go to Settings → Users. For Managers, tap “Reset Password”: they get an email link to choose a new password (the link works for 10 minutes).", "For Staff without an email, edit the user and type a new password. They will be asked to change it when they log in.", "You can change your own password in Settings → Account."] },
  { q: "What the tracking link is and how customers use it", a: ["Every bill has a private link. The customer gets it on WhatsApp.", "On that page the customer can see the order status (Order Received, In Progress, Ready, Out for Delivery, Delivered), download the bill as a PDF, pay the balance by UPI, and ask for home delivery.", "Only people who have the link can open it."] },
  { q: "How to record a payment", a: ["Open the bill. If money is due, you will see “Record Payment”.", "Type the amount, choose Cash, UPI or Card and save. The balance goes down and the payment is added to the bill.", "If the customer paid by UPI from the tracking page, you will see a notice: check your UPI app and tap “Mark Balance Paid”, or “Not Received” if the money did not come."] },
  { q: "How to generate reports", a: ["Open Reports in the menu.", "Daily Sales shows one day: bills, money received by Cash / UPI / Card, expenses and profit.", "Sales Report shows any dates you choose, every bill, and you can download it as PDF or CSV.", "Outstanding Dues lists customers who still have to pay. GST Report shows the GST for filing. Expenses has a “Download Report” button for your expenses."] },
];

interface Mine {
  id: number;
  ticketCode: string;
  issueType: string;
  description: string;
  status: string;
  createdAt: string;
}
const STATUS_LABEL: Record<string, string> = { OPEN: "Open", IN_PROGRESS: "In progress", RESOLVED: "Resolved" };

export default function HelpPage() {
  const toast = useToast();
  const me = useUser();
  const [open, setOpen] = useState<number | null>(null);
  const [issueType, setIssueType] = useState<string>(ISSUE_TYPES[0]);
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [shot, setShot] = useState<string | null>(null);
  const [shotName, setShotName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [mine, setMine] = useState<Mine[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api<Mine[]>("/api/support-tickets").then(setMine).catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError("The screenshot must be 5 MB or smaller");
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return setError("Please choose a PNG, JPEG or WebP picture");
    try {
      setShot(await fileToImageDataUrl(file, { maxSide: 1600, maxChars: 2_500_000 })); // made smaller in the browser so it can be sent
      setShotName(file.name);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!description.trim()) return setError("Please describe the problem");
    setBusy(true);
    try {
      const r = await api<{ ticketCode: string }>("/api/support-tickets", {
        method: "POST",
        json: { issueType, description: description.trim(), contactEmail: email.trim() || undefined, screenshot: shot || undefined },
      });
      setDone(r.ticketCode);
      setDescription("");
      setShot(null);
      setShotName("");
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Help" />

      <section className="card mb-6 p-4 sm:p-5" aria-label="Frequently asked questions">
        <h2 className="mb-3 text-lg font-semibold text-gray-900">How do I…?</h2>
        <ul className="divide-y divide-gray-100">
          {FAQ.map((item, i) => (
            <li key={item.q}>
              <button type="button" className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2 text-left font-medium text-gray-800" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <span>{item.q}</span>
                <span aria-hidden className={`text-xs text-gray-400 transition-transform ${open === i ? "rotate-90" : ""}`}>▶</span>
              </button>
              {open === i && (
                <ol className="mb-3 list-decimal space-y-1.5 pl-6 text-sm text-gray-700">
                  {item.a.map((line, k) => <li key={k}>{line}</li>)}
                </ol>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-4 sm:p-5" aria-label="Contact support">
        <h2 className="mb-1 text-lg font-semibold text-gray-900">Contact Support / Report an Issue</h2>
        <p className="mb-3 text-sm text-gray-600">Tell us what went wrong or what you need. Having a problem? A picture of the screen helps us a lot.</p>
        {done ? (
          <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-green-900" role="status">
            <p className="font-semibold">Your ticket {done} has been submitted.</p>
            <p className="text-sm">We&apos;ll get back to you within 24 hours.</p>
            <button type="button" className="btn-secondary mt-3" onClick={() => setDone(null)}>Send another</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="label" htmlFor="h-type">Issue type</label>
              <select id="h-type" className="input" value={issueType} onChange={(e) => setIssueType(e.target.value)}>
                {ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="h-desc">Description *</label>
              <textarea id="h-desc" className="input" rows={5} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What happened? What did you expect?" />
              <p className="mt-0.5 text-right text-xs text-gray-400">{description.length}/1000</p>
            </div>
            <div>
              <label className="label" htmlFor="h-email">Contact email</label>
              <input id="h-email" className="input" type="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} placeholder={me.name ? "Where can we reach you?" : ""} />
            </div>
            <div>
              <span className="label">Screenshot <span className="font-normal text-gray-500">(optional, one picture up to 5 MB)</span></span>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>{shot ? "Change picture" : "Choose picture"}</button>
                {shot && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shot} alt="Screenshot preview" className="h-12 w-12 rounded border object-cover" />
                    <span className="max-w-[12rem] truncate text-sm text-gray-600">{shotName}</span>
                    <button type="button" className="text-sm text-red-600 underline" onClick={() => { setShot(null); setShotName(""); }}>Remove</button>
                  </>
                )}
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} aria-label="Screenshot file" />
              </div>
            </div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="btn-primary w-full sm:w-auto" disabled={busy}>{busy ? "Sending…" : "Send to OptiBill Support"}</button>
          </form>
        )}

        {mine.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-2 font-semibold text-gray-800">Your tickets</h3>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {mine.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-gray-900">{t.ticketCode}</span>
                    <span className="ml-2 text-gray-500">{t.issueType}</span>
                    <p className="truncate text-gray-600">{t.description}</p>
                    <p className="text-xs text-gray-400">{formatDateTime(t.createdAt)}</p>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${t.status === "RESOLVED" ? "bg-green-100 text-green-800" : t.status === "IN_PROGRESS" ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"}`}>{STATUS_LABEL[t.status] ?? t.status}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
