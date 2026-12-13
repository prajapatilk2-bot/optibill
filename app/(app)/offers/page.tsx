"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import { api } from "@/lib/api";
import { formatMoney, formatDate } from "@/lib/format";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { isSuperAdmin, isManager } from "@/lib/roles";
import { EmptyState, Modal, PageHeader, Spinner } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui";

export interface StoreOffer {
  id: number;
  name: string;
  type: "OFFER" | "COUPON" | "MEMBERSHIP";
  description: string | null;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: number;
  code: string | null;
  isActive: boolean;
  validFrom: string | null;
  validTo: string | null;
  createdAt: string;
}

const TYPE_LABELS: Record<string, string> = { OFFER: "Offer", COUPON: "Coupon", MEMBERSHIP: "Membership" };
const TYPE_COLORS: Record<string, string> = {
  OFFER: "bg-orange-100 text-orange-800",
  COUPON: "bg-blue-100 text-blue-800",
  MEMBERSHIP: "bg-purple-100 text-purple-800",
};
const TYPE_ICONS: Record<string, string> = { OFFER: "🏷️", COUPON: "🎟️", MEMBERSHIP: "⭐" };

function discountLabel(o: StoreOffer) {
  return o.discountType === "PERCENT" ? `${o.discountValue}% off` : `${formatMoney(o.discountValue)} off`;
}

interface OfferForm {
  name: string;
  type: StoreOffer["type"];
  description: string;
  discountType: StoreOffer["discountType"];
  discountValue: string;
  code: string;
  isActive: boolean;
  validFrom: string;
  validTo: string;
}

const emptyForm: OfferForm = {
  name: "",
  type: "OFFER",
  description: "",
  discountType: "PERCENT",
  discountValue: "",
  code: "",
  isActive: false,
  validFrom: "",
  validTo: "",
};

export default function OffersPage() {
  const toast = useToast();
  const user = useUser();
  const canManage = isSuperAdmin(user.role) || isManager(user.role);
  const canDelete = isSuperAdmin(user.role);

  const { data: offers, isLoading } = useSWR<StoreOffer[]>("/api/offers");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StoreOffer | null>(null);
  const [form, setForm] = useState<OfferForm>({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<StoreOffer | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyForm });
    setShowForm(true);
  }

  function openEdit(o: StoreOffer) {
    setEditing(o);
    setForm({
      name: o.name,
      type: o.type,
      description: o.description ?? "",
      discountType: o.discountType,
      discountValue: String(o.discountValue),
      code: o.code ?? "",
      isActive: o.isActive,
      validFrom: o.validFrom ? o.validFrom.slice(0, 10) : "",
      validTo: o.validTo ? o.validTo.slice(0, 10) : "",
    });
    setShowForm(true);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("Name is required");
    const val = Number(form.discountValue);
    if (!val || val <= 0) return toast.error("Discount value must be greater than 0");
    if (form.discountType === "PERCENT" && val > 100) return toast.error("Percentage discount cannot exceed 100%");
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        type: form.type,
        description: form.description.trim() || null,
        discountType: form.discountType,
        discountValue: val,
        code: form.type === "COUPON" ? (form.code.trim().toUpperCase() || null) : null,
        isActive: form.isActive,
        validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00`).toISOString() : null,
        validTo: form.validTo ? new Date(`${form.validTo}T23:59:59`).toISOString() : null,
      };
      if (editing) {
        await api(`/api/offers/${editing.id}`, { method: "PATCH", json: payload });
        toast.success("Offer updated");
      } else {
        await api("/api/offers", { method: "POST", json: payload });
        toast.success("Offer created");
      }
      setShowForm(false);
      mutate("/api/offers");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function toggle(o: StoreOffer) {
    setToggling(o.id);
    try {
      await api(`/api/offers/${o.id}`, { method: "PATCH", json: { isActive: !o.isActive } });
      toast.success(o.isActive ? `"${o.name}" deactivated` : `"${o.name}" activated`);
      mutate("/api/offers");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setToggling(null);
    }
  }

  async function del() {
    if (!deleting) return;
    try {
      await api(`/api/offers/${deleting.id}`, { method: "DELETE" });
      toast.success(`"${deleting.name}" deleted`);
      setDeleting(null);
      mutate("/api/offers");
    } catch (e) {
      toast.error((e as Error).message);
      setDeleting(null);
    }
  }

  const byType = (type: string) => (offers ?? []).filter((o) => o.type === type);

  return (
    <>
      <PageHeader title="Offers & Promotions">
        {canManage && (
          <button className="btn-primary" onClick={openCreate}>+ Create Offer</button>
        )}
      </PageHeader>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : !offers || offers.length === 0 ? (
        <EmptyState
          icon="🏷️"
          title="No offers yet"
          hint="Create offers, coupons or memberships. Active ones appear during billing so staff can apply them."
          action={canManage ? <button className="btn-primary" onClick={openCreate}>Create first offer</button> : undefined}
        />
      ) : (
        <div className="space-y-6">
          {["OFFER", "COUPON", "MEMBERSHIP"].map((type) => {
            const list = byType(type);
            if (list.length === 0) return null;
            return (
              <section key={type}>
                <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-gray-500">
                  <span>{TYPE_ICONS[type]}</span> {TYPE_LABELS[type]}s
                </h2>
                <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
                  {list.map((o) => (
                    <li key={o.id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${o.isActive ? "" : "opacity-60"}`}>
                      {/* Active toggle */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={o.isActive}
                        disabled={!canManage || toggling === o.id}
                        onClick={() => toggle(o)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-default ${
                          o.isActive ? "bg-indigo-600" : "bg-gray-300"
                        }`}
                        title={o.isActive ? "Click to deactivate" : "Click to activate"}
                      >
                        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${o.isActive ? "translate-x-6" : "translate-x-1"}`} />
                      </button>

                      {/* Info */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-gray-900">{o.name}</span>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TYPE_COLORS[o.type]}`}>{discountLabel(o)}</span>
                          {o.isActive && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Active</span>}
                          {o.code && <span className="rounded-full bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-700">Code: {o.code}</span>}
                        </div>
                        {o.description && <p className="mt-0.5 text-sm text-gray-500">{o.description}</p>}
                        {(o.validFrom || o.validTo) && (
                          <p className="mt-0.5 text-xs text-gray-400">
                            {o.validFrom && <>From {formatDate(o.validFrom)}</>}
                            {o.validFrom && o.validTo && " · "}
                            {o.validTo && <>Until {formatDate(o.validTo)}</>}
                          </p>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex shrink-0 gap-2">
                        {canManage && (
                          <button className="btn-secondary text-sm" onClick={() => openEdit(o)}>Edit</button>
                        )}
                        {canDelete && (
                          <button className="btn text-sm border border-red-200 text-red-600 hover:bg-red-50" onClick={() => setDeleting(o)}>Delete</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {/* Create / Edit modal */}
      {showForm && (
        <Modal title={editing ? "Edit Offer" : "Create Offer"} onClose={() => setShowForm(false)}>
          <div className="space-y-4">
            {/* Type selector */}
            <div>
              <p className="label">Type</p>
              <div className="grid grid-cols-3 gap-2">
                {(["OFFER", "COUPON", "MEMBERSHIP"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setForm({ ...form, type: t })}
                    className={`rounded-lg border py-2 text-sm font-medium ${form.type === t ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"}`}
                  >
                    {TYPE_ICONS[t]} {TYPE_LABELS[t]}
                  </button>
                ))}
              </div>
            </div>

            {/* Name */}
            <div>
              <label className="label" htmlFor="of-name">Name *</label>
              <input id="of-name" className="input" placeholder={form.type === "COUPON" ? "e.g. Diwali Coupon" : form.type === "MEMBERSHIP" ? "e.g. Gold Membership" : "e.g. Diwali Sale"} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>

            {/* Description */}
            <div>
              <label className="label" htmlFor="of-desc">Description (shown to billing staff)</label>
              <input id="of-desc" className="input" placeholder="Optional short note" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>

            {/* Discount */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="label">Discount type</p>
                <div className="grid grid-cols-2 gap-1">
                  {(["PERCENT", "AMOUNT"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setForm({ ...form, discountType: t })} className={`rounded-lg border py-2 text-sm font-medium ${form.discountType === t ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700"}`}>
                      {t === "PERCENT" ? "%" : "₹"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="label" htmlFor="of-val">Discount value *</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{form.discountType === "PERCENT" ? "%" : "₹"}</span>
                  <input id="of-val" className="input pl-8" type="number" min="0.01" step="any" placeholder={form.discountType === "PERCENT" ? "20" : "500"} value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
                </div>
              </div>
            </div>

            {/* Coupon code */}
            {form.type === "COUPON" && (
              <div>
                <label className="label" htmlFor="of-code">Coupon code (optional)</label>
                <input id="of-code" className="input font-mono uppercase" placeholder="e.g. DIWALI20" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} maxLength={50} />
              </div>
            )}

            {/* Validity */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="of-from">Valid from (optional)</label>
                <input id="of-from" className="input" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
              </div>
              <div>
                <label className="label" htmlFor="of-to">Valid until (optional)</label>
                <input id="of-to" className="input" type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
              </div>
            </div>

            {/* Active toggle */}
            <label className="flex cursor-pointer items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={form.isActive}
                onClick={() => setForm({ ...form, isActive: !form.isActive })}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${form.isActive ? "bg-indigo-600" : "bg-gray-300"}`}
              >
                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${form.isActive ? "translate-x-6" : "translate-x-1"}`} />
              </button>
              <span className="text-sm font-medium text-gray-700">Active (show during billing)</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={save}>
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Offer"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete "${deleting.name}"?`}
          message="This offer will be permanently removed."
          confirmLabel="Delete"
          busy={false}
          onConfirm={del}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
