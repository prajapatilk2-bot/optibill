"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { formatDate, formatMoney } from "@/lib/format";
import { whatsappNumber } from "@/lib/whatsapp";
import { prescriptionWhatsappText } from "@/lib/rxMessage";
import type { Prescription } from "@/lib/types";
import { EmptyState, Spinner } from "@/components/ui";
import { useShop } from "@/components/SessionContext";

const dash = (s: string | null | undefined) => (s && s.trim() ? s : "—");

/** Age in whole years from a YYYY-MM-DD date of birth */
function ageOf(dob: string | null | undefined): number | null {
  if (!dob || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const [y, m, d] = dob.split("-").map(Number);
  const now = new Date();
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a >= 0 && a < 130 ? a : null;
}

export default function PrescriptionDetailPage() {
  return (
    <Suspense>
      <Detail />
    </Suspense>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const shop = useShop();
  const [rx, setRx] = useState<Prescription | null>(null);
  const [missing, setMissing] = useState(false);
  const printed = useRef(false);

  useEffect(() => {
    api<Prescription>(`/api/prescriptions/${id}`).then(setRx).catch(() => setMissing(true));
  }, [id]);

  // "Save & Print" / the Print buttons elsewhere arrive with ?print=1: print as soon as the card is on screen
  useEffect(() => {
    if (rx && params.get("print") === "1" && !printed.current) {
      printed.current = true;
      setTimeout(() => window.print(), 400);
    }
  }, [rx, params]);

  if (missing)
    return (
      <div className="card">
        <EmptyState icon="❓" title="Prescription not found" action={<Link href="/prescriptions" className="btn-primary">Back</Link>} />
      </div>
    );
  if (!rx) return <Spinner />;

  const age = ageOf(rx.customer?.dob);
  const add = (eye: "od" | "os") => (eye === "od" ? rx.odAdd ?? rx.add : rx.osAdd ?? rx.add);
  const pdFar = rx.pdFar ?? rx.pd;
  const phone = rx.customer?.mobile ?? rx.mobile;
  const wa = whatsappNumber(phone);
  const waUrl = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(prescriptionWhatsappText(rx, shop))}` : null;

  const rows = [
    { label: "OD (Right Eye)", sph: rx.odSph, cyl: rx.odCyl, axis: rx.odAxis, add: add("od"), vision: rx.odVision },
    { label: "OS (Left Eye)", sph: rx.osSph, cyl: rx.osCyl, axis: rx.osAxis, add: add("os"), vision: rx.osVision },
  ];

  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-gray-900">Prescription</h1>
        <div className="flex flex-wrap gap-2">
          <Link href={rx.customerId ? `/customers/${rx.customerId}` : "/prescriptions"} className="btn-secondary">← Back</Link>
          <button className="btn-primary" onClick={() => window.print()}>🖨️ Print</button>
          <Link href={`/prescriptions/${rx.id}/edit`} className="btn-secondary">✏️ Edit</Link>
          {waUrl ? (
            <a href={waUrl} target="_blank" rel="noopener noreferrer" className="btn bg-green-600 text-white hover:bg-green-700">WhatsApp to Customer</a>
          ) : (
            <button className="btn bg-green-600 text-white opacity-50" disabled title="No mobile number on this prescription">WhatsApp to Customer</button>
          )}
        </div>
      </div>

      {rx.linkedBill && (
        <section className="card no-print mb-4 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <div>
            <h2 className="mb-1 font-semibold text-gray-800">🧾 Linked Bill</h2>
            <p className="font-medium text-indigo-700">{rx.linkedBill.billNo}</p>
            <p className="text-gray-600">{formatDate(rx.linkedBill.date)} · {formatMoney(rx.linkedBill.total)}</p>
          </div>
          <Link href={`/billing/${rx.linkedBill.id}`} className="btn-secondary">View Bill</Link>
        </section>
      )}

      <div className="card print-area mx-auto max-w-3xl p-4 sm:p-8" aria-label="Prescription card">
        {/* Shop */}
        <div className="mb-4 flex items-center justify-center gap-4 border-b-2 border-gray-300 pb-4 text-center">
          {shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt="" className="h-14 w-auto max-w-[120px] object-contain" />
          )}
          <div>
            <h2 className="text-2xl font-bold text-indigo-700 print:text-black">{shop.shopName}</h2>
            {shop.address && <p className="text-xs text-gray-500 print:text-gray-700">{shop.address}</p>}
            {shop.phone && <p className="text-xs text-gray-500 print:text-gray-700">Phone: {shop.phone}</p>}
          </div>
        </div>
        <p className="mb-4 text-center text-sm font-bold uppercase tracking-widest text-gray-700">Eye Prescription</p>

        {/* Patient */}
        <div className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
          <Field label="Patient" value={rx.name} />
          <Field label={age !== null ? "Age" : "Age / DOB"} value={age !== null ? `${age} yrs${rx.customer?.dob ? ` (${formatDate(rx.customer.dob)})` : ""}` : "—"} />
          <Field label="Phone" value={dash(phone)} />
          <Field label="Date" value={formatDate(rx.date)} />
        </div>

        {/* Rx table */}
        <div className="mb-4 overflow-x-auto">
        <table className="w-full border-collapse border border-gray-400 text-center text-sm">
          <thead className="bg-gray-100 print:bg-gray-100">
            <tr>
              <th className="border border-gray-400 p-2" />
              {["SPH", "CYL", "AXIS", "ADD", "VISION"].map((h) => <th key={h} className="border border-gray-400 p-2 text-xs font-bold tracking-wide">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row" className="border border-gray-400 p-2 text-left font-bold">{r.label}</th>
                {[r.sph, r.cyl, r.axis, r.add, r.vision].map((v, i) => <td key={i} className="border border-gray-400 p-2 text-base font-semibold tabular-nums">{dash(v)}</td>)}
              </tr>
            ))}
            <tr>
              <th scope="row" className="border border-gray-400 p-2 text-left font-bold">PD</th>
              <td colSpan={5} className="border border-gray-400 p-2 text-left">
                Far PD: <b>{pdFar ? `${pdFar} mm` : "—"}</b>
                {rx.pdNear && <span className="ml-6">Near PD: <b>{rx.pdNear} mm</b></span>}
              </td>
            </tr>
          </tbody>
        </table>
        </div>

        {/* Recommendation */}
        {(rx.lensType || rx.lensCoating || rx.frameSize) && (
          <div className="mb-4 rounded-md border border-gray-300 p-3">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-600">Lens Recommendation</p>
            <div className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
              <Field label="Lens Type" value={dash(rx.lensType)} />
              <Field label="Coating" value={dash(rx.lensCoating)} />
              <Field label="Frame Size" value={dash(rx.frameSize)} />
            </div>
          </div>
        )}
        {rx.remarks && (
          <div className="mb-4">
            <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Notes</p>
            <p className="mt-1 whitespace-pre-line text-sm">{rx.remarks}</p>
          </div>
        )}

        {/* Doctor + signature */}
        <div className="mt-10 flex flex-wrap items-end justify-between gap-6 text-sm">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-600">Doctor / Optometrist</p>
            <p className="mt-1 font-medium">{dash(rx.doctorName)}</p>
          </div>
          <div className="text-center">
            <p className="mb-1 w-48 max-w-full border-b border-gray-500">&nbsp;</p>
            <p className="text-xs text-gray-600">Signature</p>
          </div>
        </div>
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500 print:text-gray-600">{label}</p>
      <p className="mt-0.5 font-medium text-gray-900">{value}</p>
    </div>
  );
}
