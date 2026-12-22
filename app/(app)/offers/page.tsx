"use client";

import { useState } from "react";
import useSWR, { mutate } from "swr";
import { api } from "@/lib/api";
import { toDateStr } from "@/lib/dates";
import { formatMoney, formatDate } from "@/lib/format";
import { useToast } from "@/components/Toast";
import { useUser } from "@/components/SessionContext";
import { isSuperAdmin } from "@/lib/roles";
import { hasPermission } from "@/lib/permissions";
import { EmptyState, Modal, PageHeader, Spinner, ConfirmDialog } from "@/components/ui";
import type { Category, StockItem } from "@/lib/types";
import {
  SCOPE_LABELS,
  DURATION_UNITS,
  describeBenefit,
  durationLabel,
  parseBenefits,
  type Benefit,
  type BenefitScope,
  type DurationUnit,
} from "@/lib/benefits";

// ---------------------------------------------------------------- shared types / helpers
export interface StoreOffer {
  id: number;
  name: string;
  type: "OFFER" | "COUPON";
  description: string | null;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: number;
  code: string | null;
  isActive: boolean;
  validFrom: string | null;
  validTo: string | null;
  createdAt: string;
  scopeType: BenefitScope;
  scopeId: number | null;
  scopeName: string | null;
  giftStockItemId: number | null;
  giftName: string | null;
  giftQuantity: number;
  giftPrice: number;
  giftChargeInBill: boolean;
  giftShowPrice: boolean;
}

interface MembershipPlan {
  id: number;
  name: string;
  description: string | null;
  durationValue: number;
  durationUnit: DurationUnit;
  price: number;
  maxUses: number | null;
  benefits: unknown;
  isActive: boolean;
  _count?: { memberships: number };
}

interface SoldMembership {
  id: number;
  planName: string;
  customerName: string | null;
  mobile: string;
  price: number;
  startsAt: string;
  endsAt: string;
  status: "ACTIVE" | "CANCELLED";
  maxUses: number | null;
  usesCount: number;
  soldBillNo: string | null;
}

const TYPE_LABELS: Record<StoreOffer["type"], string> = { OFFER: "Offer", COUPON: "Coupon" };
const TYPE_COLORS: Record<StoreOffer["type"], string> = { OFFER: "bg-orange-100 text-orange-800", COUPON: "bg-blue-100 text-blue-800" };
const TYPE_ICONS: Record<StoreOffer["type"], string> = { OFFER: "🏷️", COUPON: "🎟️" };
const SCOPES: BenefitScope[] = ["ALL", "CATEGORY", "SUBCATEGORY", "PRODUCT"];
const UNIT_LABELS: Record<DurationUnit, string> = { DAYS: "Days", MONTHS: "Months", YEARS: "Years" };

/** "20% off Frames", "₹500 off the whole bill" */
function discountText(type: "PERCENT" | "AMOUNT", value: number, scope: BenefitScope, scopeName: string | null) {
  const what = type === "PERCENT" ? `${value}% off` : `${formatMoney(value)} off`;
  const on = scope === "ALL" ? "the whole bill" : scopeName || SCOPE_LABELS[scope].toLowerCase();
  return `${what} ${on}`;
}

/** "+ Free: Lens cleaner × 1" */
function giftText(name: string | null, qty: number, price: number, charge = true, show = true) {
  const what = !charge || price === 0 ? "Free" : `${formatMoney(price)} each`;
  return `+ ${what}: ${name ?? "Gift"}${qty > 1 ? ` × ${qty}` : ""}${show ? "" : " (price not shown on bill)"}`;
}

function offerSummary(o: StoreOffer): string[] {
  const lines: string[] = [];
  if (o.discountValue > 0) lines.push(discountText(o.discountType, o.discountValue, o.scopeType, o.scopeName));
  if (o.giftStockItemId) lines.push(giftText(o.giftName, o.giftQuantity, o.giftPrice, o.giftChargeInBill, o.giftShowPrice));
  return lines;
}

const stockLabel = (s: StockItem) => `${s.productName}${s.category?.name ? ` (${s.category.name})` : ""}`;

function Switch({ on, disabled, onClick, title }: { on: boolean; disabled?: boolean; onClick: () => void; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-default ${on ? "bg-indigo-600" : "bg-gray-300"}`}
    >
      <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-6" : "translate-x-1"}`} />
    </button>
  );
}

/** The "which category / sub-category / product" dropdown for a scope. */
function TargetSelect({
  id,
  scope,
  value,
  onChange,
  categories,
  stock,
}: {
  id?: string;
  scope: BenefitScope;
  value: string;
  onChange: (v: string) => void;
  categories: Category[];
  stock: StockItem[];
}) {
  if (scope === "ALL") return null;
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-label={SCOPE_LABELS[scope]}>
      <option value="">Choose {SCOPE_LABELS[scope].toLowerCase()}…</option>
      {scope === "CATEGORY" && categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      {scope === "SUBCATEGORY" &&
        categories.flatMap((c) => (c.subCategories ?? []).map((s) => <option key={s.id} value={s.id}>{c.name} › {s.name}</option>))}
      {scope === "PRODUCT" && stock.map((s) => <option key={s.id} value={s.id}>{stockLabel(s)}</option>)}
    </select>
  );
}

const TABS = [
  { key: "offers", label: "Offers & Coupons" },
  { key: "memberships", label: "Memberships" },
] as const;
type Tab = (typeof TABS)[number]["key"];

// ---------------------------------------------------------------- page
export default function OffersPage() {
  const user = useUser();
  const canManage = hasPermission(user, "manage_offers");
  const canDelete = isSuperAdmin(user.role);
  const [tab, setTab] = useState<Tab>("offers");

  // categories and products feed the "applies to" / gift pickers (only managers edit, so only they load them)
  const { data: catData } = useSWR<Category[]>(canManage ? "/api/categories" : null);
  const { data: stockData } = useSWR<StockItem[]>(canManage ? "/api/stock" : null);
  const categories = catData ?? [];
  const stock = stockData ?? [];

  return (
    <>
      <PageHeader title="Offers & Promotions" />

      <div className="mb-4 flex gap-1 border-b border-gray-200" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === t.key ? "border-indigo-600 text-indigo-700" : "border-transparent text-gray-500 hover:text-gray-700"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "offers" ? (
        <OffersTab canManage={canManage} canDelete={canDelete} categories={categories} stock={stock} />
      ) : canManage ? (
        <MembershipsTab canDelete={canDelete} categories={categories} stock={stock} />
      ) : (
        <EmptyState icon="⭐" title="Memberships" hint="Ask the owner or a manager to create and manage membership plans. When a customer's membership is active you can use it from the billing screen." />
      )}
    </>
  );
}

// ================================================================ Offers & Coupons tab
interface OfferForm {
  name: string;
  type: StoreOffer["type"];
  description: string;
  discountType: "PERCENT" | "AMOUNT";
  discountValue: string;
  code: string;
  isActive: boolean;
  validFrom: string;
  validTo: string;
  scopeType: BenefitScope;
  scopeId: string;
  giftStockItemId: string;
  giftQuantity: string;
  giftPrice: string;
  giftChargeInBill: boolean; // true: its price is part of the bill total; false: free, not in the total
  giftShowPrice: boolean; // print its price on the bill
}

const emptyOffer: OfferForm = {
  name: "",
  type: "OFFER",
  description: "",
  discountType: "PERCENT",
  discountValue: "",
  code: "",
  isActive: false,
  validFrom: "",
  validTo: "",
  scopeType: "ALL",
  scopeId: "",
  giftStockItemId: "",
  giftQuantity: "1",
  giftPrice: "0",
  giftChargeInBill: false, // a new gift is free unless the owner chooses to charge for it
  giftShowPrice: true,
};

function OffersTab({ canManage, canDelete, categories, stock }: { canManage: boolean; canDelete: boolean; categories: Category[]; stock: StockItem[] }) {
  const toast = useToast();
  const { data: offers, isLoading, error } = useSWR<StoreOffer[]>("/api/offers");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<StoreOffer | null>(null);
  const [form, setForm] = useState<OfferForm>({ ...emptyOffer });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<StoreOffer | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);

  function openCreate() {
    setEditing(null);
    setForm({ ...emptyOffer });
    setShowForm(true);
  }

  function openEdit(o: StoreOffer) {
    setEditing(o);
    setForm({
      name: o.name,
      type: o.type,
      description: o.description ?? "",
      discountType: o.discountType,
      discountValue: o.discountValue > 0 ? String(o.discountValue) : "",
      code: o.code ?? "",
      isActive: o.isActive,
      validFrom: o.validFrom ? toDateStr(new Date(o.validFrom)) : "",
      validTo: o.validTo ? toDateStr(new Date(o.validTo)) : "",
      scopeType: o.scopeType ?? "ALL",
      scopeId: o.scopeId != null ? String(o.scopeId) : "",
      giftStockItemId: o.giftStockItemId != null ? String(o.giftStockItemId) : "",
      giftQuantity: String(o.giftQuantity || 1),
      giftPrice: String(o.giftPrice || 0),
      giftChargeInBill: o.giftChargeInBill ?? o.giftPrice > 0,
      giftShowPrice: o.giftShowPrice ?? true,
    });
    setShowForm(true);
  }

  async function save() {
    if (!form.name.trim()) return toast.error("Name is required");
    const val = form.discountValue.trim() === "" ? 0 : Number(form.discountValue);
    const hasGift = !!form.giftStockItemId;
    if (!Number.isFinite(val) || val < 0) return toast.error("Enter a valid discount value");
    if (val === 0 && !hasGift) return toast.error("Give a discount, a gift product, or both");
    if (form.discountType === "PERCENT" && val > 100) return toast.error("Percentage discount cannot exceed 100%");
    if (val > 0 && form.scopeType !== "ALL" && !form.scopeId) return toast.error(`Choose the ${SCOPE_LABELS[form.scopeType].toLowerCase()} this offer applies to`);
    const giftQty = Number(form.giftQuantity);
    const giftPrice = form.giftPrice.trim() === "" ? 0 : Number(form.giftPrice);
    if (hasGift) {
      if (!Number.isInteger(giftQty) || giftQty < 1 || giftQty > 100) return toast.error("Gift quantity must be a whole number from 1 to 100");
      if (!Number.isFinite(giftPrice) || giftPrice < 0) return toast.error("Gift price can't be negative");
      if (form.giftChargeInBill && giftPrice <= 0) return toast.error("Enter the price to include in the bill, or choose 'Free'");
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        type: form.type,
        description: form.description.trim() || null,
        discountType: form.discountType,
        discountValue: val,
        code: form.type === "COUPON" ? form.code.trim().toUpperCase() || null : null,
        isActive: form.isActive,
        validFrom: form.validFrom ? new Date(`${form.validFrom}T00:00:00`).toISOString() : null,
        validTo: form.validTo ? new Date(`${form.validTo}T23:59:59`).toISOString() : null,
        scopeType: form.scopeType,
        scopeId: form.scopeType !== "ALL" && form.scopeId ? Number(form.scopeId) : null,
        giftStockItemId: hasGift ? Number(form.giftStockItemId) : null,
        giftQuantity: hasGift ? giftQty : 1,
        giftPrice: hasGift ? giftPrice : 0,
        giftChargeInBill: hasGift ? form.giftChargeInBill : true,
        giftShowPrice: hasGift ? form.giftShowPrice : true,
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
      mutate("/api/offers");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  const byType = (type: StoreOffer["type"]) => (offers ?? []).filter((o) => o.type === type);

  return (
    <>
      {canManage && (
        <div className="mb-4 flex justify-end">
          <button className="btn-primary" onClick={openCreate}>+ Create Offer</button>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : error ? (
        <p className="py-10 text-center text-sm text-red-600">Couldn&apos;t load offers: {(error as Error).message}</p>
      ) : !offers || offers.length === 0 ? (
        <EmptyState
          icon="🏷️"
          title="No offers yet"
          hint="Create offers and coupons: a discount on the whole bill or on chosen products, and/or a free or special-price gift product. Active ones appear during billing so staff can apply them."
          action={canManage ? <button className="btn-primary" onClick={openCreate}>Create first offer</button> : undefined}
        />
      ) : (
        <div className="space-y-6">
          {(["OFFER", "COUPON"] as const).map((type) => {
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
                      <Switch on={o.isActive} disabled={!canManage || toggling === o.id} onClick={() => toggle(o)} title={o.isActive ? "Click to deactivate" : "Click to activate"} />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-gray-900">{o.name}</span>
                          {o.isActive && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Active</span>}
                          {o.code && <span className="rounded-full bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-700">Code: {o.code}</span>}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {offerSummary(o).map((line) => (
                            <span key={line} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TYPE_COLORS[o.type]}`}>{line}</span>
                          ))}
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

                      <div className="flex shrink-0 gap-2">
                        {canManage && <button className="btn-secondary text-sm" onClick={() => openEdit(o)}>Edit</button>}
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

      {showForm && (
        <Modal title={editing ? "Edit Offer" : "Create Offer"} onClose={() => setShowForm(false)}>
          <div className="space-y-4">
            <div>
              <p className="label">Type</p>
              <div className="grid grid-cols-2 gap-2">
                {(["OFFER", "COUPON"] as const).map((t) => (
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
              <p className="mt-1 text-xs text-gray-400">Memberships are sold plans: create them in the Memberships tab.</p>
            </div>

            <div>
              <label className="label" htmlFor="of-name">Name *</label>
              <input id="of-name" className="input" placeholder={form.type === "COUPON" ? "e.g. Diwali Coupon" : "e.g. Diwali Sale"} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>

            <div>
              <label className="label" htmlFor="of-desc">Description (shown to billing staff)</label>
              <input id="of-desc" className="input" placeholder="Optional short note" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>

            {/* Applies to */}
            <div className="space-y-2 rounded-lg border border-gray-200 p-3">
              <label className="label" htmlFor="of-scope">Discount applies to</label>
              <select id="of-scope" className="input" value={form.scopeType} onChange={(e) => setForm({ ...form, scopeType: e.target.value as BenefitScope, scopeId: "" })}>
                {SCOPES.map((s) => <option key={s} value={s}>{SCOPE_LABELS[s]}</option>)}
              </select>
              <TargetSelect scope={form.scopeType} value={form.scopeId} onChange={(v) => setForm({ ...form, scopeId: v })} categories={categories} stock={stock} />

              <div className="grid grid-cols-2 gap-3 pt-1">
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
                  <label className="label" htmlFor="of-val">Discount value{form.giftStockItemId ? "" : " *"}</label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">{form.discountType === "PERCENT" ? "%" : "₹"}</span>
                    <input id="of-val" className="input pl-8" type="number" min="0" step="any" placeholder={form.discountType === "PERCENT" ? "20" : "500"} value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
                  </div>
                </div>
              </div>
              <p className="text-xs text-gray-400">A ₹ amount is a flat sum off all the matching items together.</p>
            </div>

            {/* Gift product */}
            <div className="space-y-2 rounded-lg border border-gray-200 p-3">
              <label className="label" htmlFor="of-gift">Gift product (optional)</label>
              <select id="of-gift" className="input" value={form.giftStockItemId} onChange={(e) => setForm({ ...form, giftStockItemId: e.target.value })}>
                <option value="">No gift product</option>
                {stock.map((s) => <option key={s.id} value={s.id}>{stockLabel(s)}</option>)}
              </select>
              {form.giftStockItemId && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="of-gq">Quantity</label>
                    <input id="of-gq" className="input" type="number" min="1" max="100" step="1" value={form.giftQuantity} onChange={(e) => setForm({ ...form, giftQuantity: e.target.value })} />
                  </div>
                  <div>
                    <label className="label" htmlFor="of-gc">Price in the bill</label>
                    <select id="of-gc" className="input" value={form.giftChargeInBill ? "yes" : "no"} onChange={(e) => setForm({ ...form, giftChargeInBill: e.target.value === "yes" })}>
                      <option value="no">Free: not included in the bill total</option>
                      <option value="yes">Include its price in the bill total</option>
                    </select>
                  </div>
                  {form.giftChargeInBill && (
                    <div>
                      <label className="label" htmlFor="of-gp">Price each (₹) *</label>
                      <input id="of-gp" className="input" type="number" min="0" step="any" value={form.giftPrice} onChange={(e) => setForm({ ...form, giftPrice: e.target.value })} />
                    </div>
                  )}
                  <label className={`flex items-start gap-2 text-sm text-gray-700 ${form.giftChargeInBill ? "col-span-2" : ""}`}>
                    <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.giftShowPrice} onChange={(e) => setForm({ ...form, giftShowPrice: e.target.checked })} />
                    <span>
                      Show its price on the printed bill
                      <span className="block text-xs text-gray-400">{form.giftChargeInBill ? "Unticked: the line is in the total but its price is not printed." : "Ticked: the product's normal price is printed next to “Free”."}</span>
                    </span>
                  </label>
                </div>
              )}
            </div>

            {form.type === "COUPON" && (
              <div>
                <label className="label" htmlFor="of-code">Coupon code (optional)</label>
                <input id="of-code" className="input font-mono uppercase" placeholder="e.g. DIWALI20" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} maxLength={50} />
              </div>
            )}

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

            <div className="flex items-center gap-3">
              <Switch on={form.isActive} onClick={() => setForm({ ...form, isActive: !form.isActive })} />
              <span className="text-sm font-medium text-gray-700">Active (show during billing)</span>
            </div>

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
        <ConfirmDialog title={`Delete "${deleting.name}"?`} message="This offer will be permanently removed." confirmLabel="Delete" busy={false} onConfirm={del} onCancel={() => setDeleting(null)} />
      )}
    </>
  );
}

// ================================================================ Memberships tab
type BenefitRow =
  | { key: number; kind: "DISCOUNT"; scope: BenefitScope; targetId: string; discountType: "PERCENT" | "AMOUNT"; value: string }
  | { key: number; kind: "GIFT"; stockItemId: string; quantity: string; price: string };

let benefitKey = 1;
const newDiscountRow = (): BenefitRow => ({ key: benefitKey++, kind: "DISCOUNT", scope: "ALL", targetId: "", discountType: "PERCENT", value: "" });
const newGiftRow = (): BenefitRow => ({ key: benefitKey++, kind: "GIFT", stockItemId: "", quantity: "1", price: "0" });

function rowsFromBenefits(raw: unknown): BenefitRow[] {
  return parseBenefits(raw).map((b): BenefitRow =>
    b.kind === "DISCOUNT"
      ? { key: benefitKey++, kind: "DISCOUNT", scope: b.scope, targetId: b.targetId != null ? String(b.targetId) : "", discountType: b.discountType, value: String(b.discountValue) }
      : { key: benefitKey++, kind: "GIFT", stockItemId: String(b.stockItemId), quantity: String(b.quantity), price: String(b.price) }
  );
}

interface PlanForm {
  name: string;
  description: string;
  durationValue: string;
  durationUnit: DurationUnit;
  price: string;
  maxUses: string;
  isActive: boolean;
  rows: BenefitRow[];
}

const emptyPlan = (): PlanForm => ({ name: "", description: "", durationValue: "6", durationUnit: "MONTHS", price: "", maxUses: "", isActive: false, rows: [newDiscountRow()] });

function MembershipsTab({ canDelete, categories, stock }: { canDelete: boolean; categories: Category[]; stock: StockItem[] }) {
  const toast = useToast();
  const { data: plans, isLoading: plansLoading, error: plansError } = useSWR<MembershipPlan[]>("/api/memberships/plans");
  const { data: sold, isLoading: soldLoading, error: soldError } = useSWR<SoldMembership[]>("/api/memberships");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MembershipPlan | null>(null);
  const [form, setForm] = useState<PlanForm>(emptyPlan);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<MembershipPlan | null>(null);
  const [toggling, setToggling] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState<SoldMembership | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(emptyPlan());
    setShowForm(true);
  }

  function openEdit(p: MembershipPlan) {
    setEditing(p);
    const rows = rowsFromBenefits(p.benefits);
    setForm({
      name: p.name,
      description: p.description ?? "",
      durationValue: String(p.durationValue),
      durationUnit: p.durationUnit,
      price: String(p.price),
      maxUses: p.maxUses != null ? String(p.maxUses) : "",
      isActive: p.isActive,
      rows: rows.length > 0 ? rows : [newDiscountRow()],
    });
    setShowForm(true);
  }

  const setRow = (key: number, patch: Partial<BenefitRow>) =>
    setForm((f) => ({ ...f, rows: f.rows.map((r) => (r.key === key ? ({ ...r, ...patch } as BenefitRow) : r)) }));
  const removeRow = (key: number) => setForm((f) => ({ ...f, rows: f.rows.filter((r) => r.key !== key) }));

  async function save() {
    if (!form.name.trim()) return toast.error("Plan name is required");
    const dur = Number(form.durationValue);
    if (!Number.isInteger(dur) || dur < 1 || dur > 3650) return toast.error("Duration must be a whole number from 1 to 3650");
    const price = form.price.trim() === "" ? NaN : Number(form.price);
    if (!Number.isFinite(price) || price < 0) return toast.error("Enter the membership price (0 or more)");
    let maxUses: number | null = null;
    if (form.maxUses.trim() !== "") {
      maxUses = Number(form.maxUses);
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000) return toast.error("Visits allowed must be a whole number from 1 to 1000 (or leave empty for unlimited)");
    }
    if (form.rows.length === 0) return toast.error("Add at least one benefit (a discount or a gift product)");

    const benefits: Benefit[] = [];
    for (const [i, r] of form.rows.entries()) {
      const n = i + 1;
      if (r.kind === "DISCOUNT") {
        const v = Number(r.value);
        if (r.value.trim() === "" || !Number.isFinite(v) || v <= 0) return toast.error(`Benefit ${n}: enter a discount value greater than 0`);
        if (r.discountType === "PERCENT" && v > 100) return toast.error(`Benefit ${n}: a percentage can't be more than 100`);
        if (r.scope !== "ALL" && !r.targetId) return toast.error(`Benefit ${n}: choose the ${SCOPE_LABELS[r.scope].toLowerCase()}`);
        benefits.push({ kind: "DISCOUNT", scope: r.scope, targetId: r.scope === "ALL" ? null : Number(r.targetId), targetName: null, discountType: r.discountType, discountValue: v });
      } else {
        const q = Number(r.quantity);
        const p = r.price.trim() === "" ? 0 : Number(r.price);
        if (!r.stockItemId) return toast.error(`Benefit ${n}: choose the gift product`);
        if (!Number.isInteger(q) || q < 1 || q > 100) return toast.error(`Benefit ${n}: gift quantity must be a whole number from 1 to 100`);
        if (!Number.isFinite(p) || p < 0) return toast.error(`Benefit ${n}: gift price can't be negative (0 = free)`);
        const prod = stock.find((s) => String(s.id) === r.stockItemId);
        benefits.push({ kind: "GIFT", stockItemId: Number(r.stockItemId), name: prod?.productName ?? "Gift", quantity: q, price: p });
      }
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        durationValue: dur,
        durationUnit: form.durationUnit,
        price,
        maxUses,
        benefits,
        isActive: form.isActive,
      };
      if (editing) {
        await api(`/api/memberships/plans/${editing.id}`, { method: "PATCH", json: payload });
        toast.success("Plan updated");
      } else {
        await api("/api/memberships/plans", { method: "POST", json: payload });
        toast.success("Plan created");
      }
      setShowForm(false);
      mutate("/api/memberships/plans");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function togglePlan(p: MembershipPlan) {
    setToggling(p.id);
    try {
      await api(`/api/memberships/plans/${p.id}`, { method: "PATCH", json: { isActive: !p.isActive } });
      toast.success(p.isActive ? `"${p.name}" switched off` : `"${p.name}" switched on`);
      mutate("/api/memberships/plans");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setToggling(null);
    }
  }

  async function delPlan() {
    if (!deleting) return;
    try {
      await api(`/api/memberships/plans/${deleting.id}`, { method: "DELETE" });
      toast.success(`"${deleting.name}" deleted`);
      mutate("/api/memberships/plans");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(null);
    }
  }

  async function setStatus(m: SoldMembership, status: "ACTIVE" | "CANCELLED") {
    setBusyId(m.id);
    try {
      await api(`/api/memberships/${m.id}`, { method: "PATCH", json: { status } });
      toast.success(status === "CANCELLED" ? "Membership cancelled" : "Membership reactivated");
      mutate("/api/memberships");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
      setCancelling(null);
    }
  }

  const now = Date.now();

  return (
    <>
      {/* ---------------- plans ---------------- */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">⭐ Membership plans</h2>
        <button className="btn-primary" onClick={openCreate}>+ Create Plan</button>
      </div>

      {plansLoading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : plansError ? (
        <p className="py-6 text-center text-sm text-red-600">Couldn&apos;t load plans: {(plansError as Error).message}</p>
      ) : !plans || plans.length === 0 ? (
        <EmptyState
          icon="⭐"
          title="No membership plans yet"
          hint="Create a plan (price, duration and its benefits). Staff can then sell it to a customer on the billing screen; the customer's mobile number is linked to it."
          action={<button className="btn-primary" onClick={openCreate}>Create first plan</button>}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {plans.map((p) => {
            const benefits = parseBenefits(p.benefits);
            return (
              <div key={p.id} className={`card p-4 ${p.isActive ? "" : "opacity-70"}`}>
                <div className="flex items-start gap-3">
                  <Switch on={p.isActive} disabled={toggling === p.id} onClick={() => togglePlan(p)} title={p.isActive ? "On sale: click to switch off" : "Off: click to put on sale"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-gray-900">{p.name}</span>
                      {p.isActive && <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">On sale</span>}
                    </div>
                    <p className="mt-0.5 text-sm text-gray-700">
                      <span className="font-semibold">{formatMoney(p.price)}</span> · {durationLabel(p.durationValue, p.durationUnit)} · {p.maxUses != null ? `${p.maxUses} visit${p.maxUses === 1 ? "" : "s"}` : "Unlimited visits"}
                    </p>
                    {p.description && <p className="mt-0.5 text-sm text-gray-500">{p.description}</p>}
                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-gray-700">
                      {benefits.map((b, i) => <li key={i}>{describeBenefit(b, formatMoney)}</li>)}
                      {benefits.length === 0 && <li className="list-none text-gray-400">No benefits</li>}
                    </ul>
                    {p._count && <p className="mt-2 text-xs text-gray-400">{p._count.memberships} sold</p>}
                  </div>
                </div>
                <div className="mt-3 flex justify-end gap-2">
                  <button className="btn-secondary text-sm" onClick={() => openEdit(p)}>Edit</button>
                  {canDelete && <button className="btn text-sm border border-red-200 text-red-600 hover:bg-red-50" onClick={() => setDeleting(p)}>Delete</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ---------------- sold memberships ---------------- */}
      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-gray-500">Sold memberships</h2>
      {soldLoading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : soldError ? (
        <p className="py-6 text-center text-sm text-red-600">Couldn&apos;t load sold memberships: {(soldError as Error).message}</p>
      ) : !sold || sold.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-200 px-4 py-6 text-center text-sm text-gray-400">No memberships sold yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
          {sold.map((m) => {
            const expired = new Date(m.endsAt).getTime() < now;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-gray-900">{m.customerName || "Customer"}</span>
                    <span className="text-sm text-gray-500">{m.mobile}</span>
                    {m.status === "CANCELLED" ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Cancelled</span>
                    ) : expired ? (
                      <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold text-gray-600">Expired</span>
                    ) : (
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">Active</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-gray-600">
                    {m.planName} · {formatMoney(m.price)} · valid till {formatDate(m.endsAt)} · {m.maxUses != null ? `${m.usesCount} / ${m.maxUses} visits used` : `${m.usesCount} used`}
                    {m.soldBillNo && <> · Bill {m.soldBillNo}</>}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {m.status === "ACTIVE" ? (
                    <button className="btn text-sm border border-red-200 text-red-600 hover:bg-red-50" disabled={busyId === m.id} onClick={() => setCancelling(m)}>Cancel</button>
                  ) : (
                    <button className="btn-secondary text-sm" disabled={busyId === m.id} onClick={() => setStatus(m, "ACTIVE")}>Reactivate</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* ---------------- plan modal ---------------- */}
      {showForm && (
        <Modal title={editing ? "Edit Membership Plan" : "Create Membership Plan"} onClose={() => setShowForm(false)}>
          <div className="space-y-4">
            <div>
              <label className="label" htmlFor="mp-name">Plan name *</label>
              <input id="mp-name" className="input" placeholder="e.g. Gold Membership" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="mp-desc">Description (optional)</label>
              <input id="mp-desc" className="input" placeholder="Short note for staff" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="mp-dur">Duration *</label>
                <div className="flex gap-2">
                  <input id="mp-dur" className="input w-20" type="number" min="1" max="3650" step="1" value={form.durationValue} onChange={(e) => setForm({ ...form, durationValue: e.target.value })} />
                  <select className="input" aria-label="Duration unit" value={form.durationUnit} onChange={(e) => setForm({ ...form, durationUnit: e.target.value as DurationUnit })}>
                    {DURATION_UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="mp-price">Price (₹) *</label>
                <input id="mp-price" className="input" type="number" min="0" step="any" placeholder="e.g. 999" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
              </div>
            </div>

            <div>
              <label className="label" htmlFor="mp-uses">Visits allowed (optional)</label>
              <input id="mp-uses" className="input" type="number" min="1" max="1000" step="1" placeholder="Empty = unlimited while valid" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
              <p className="mt-1 text-xs text-gray-400">How many bills can use the benefits. Each use needs the customer&apos;s WhatsApp OTP.</p>
            </div>

            {/* Benefits */}
            <div className="space-y-2 rounded-lg border border-gray-200 p-3">
              <p className="label">Benefits *</p>
              <p className="text-xs text-gray-400">Rules don&apos;t stack: on each item the single best rule applies. A ₹ amount is a flat sum off all matching items together.</p>

              {form.rows.map((r, i) => (
                <div key={r.key} className="space-y-2 rounded-lg bg-gray-50 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{r.kind === "DISCOUNT" ? `Discount ${i + 1}` : `Gift product ${i + 1}`}</span>
                    <button type="button" className="text-sm text-red-600 hover:underline" onClick={() => removeRow(r.key)} aria-label={`Remove benefit ${i + 1}`}>Remove</button>
                  </div>
                  {r.kind === "DISCOUNT" ? (
                    <>
                      <select className="input" aria-label="Applies to" value={r.scope} onChange={(e) => setRow(r.key, { scope: e.target.value as BenefitScope, targetId: "" })}>
                        {SCOPES.map((s) => <option key={s} value={s}>{SCOPE_LABELS[s]}</option>)}
                      </select>
                      <TargetSelect scope={r.scope} value={r.targetId} onChange={(v) => setRow(r.key, { targetId: v })} categories={categories} stock={stock} />
                      <div className="grid grid-cols-2 gap-2">
                        <select className="input" aria-label="Discount type" value={r.discountType} onChange={(e) => setRow(r.key, { discountType: e.target.value as "PERCENT" | "AMOUNT" })}>
                          <option value="PERCENT">% off</option>
                          <option value="AMOUNT">₹ off</option>
                        </select>
                        <input className="input" type="number" min="0" step="any" aria-label="Discount value" placeholder={r.discountType === "PERCENT" ? "e.g. 50" : "e.g. 500"} value={r.value} onChange={(e) => setRow(r.key, { value: e.target.value })} />
                      </div>
                    </>
                  ) : (
                    <>
                      <select className="input" aria-label="Gift product" value={r.stockItemId} onChange={(e) => setRow(r.key, { stockItemId: e.target.value })}>
                        <option value="">Choose product…</option>
                        {stock.map((s) => <option key={s.id} value={s.id}>{stockLabel(s)}</option>)}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <input className="input" type="number" min="1" max="100" step="1" aria-label="Quantity" placeholder="Qty" value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} />
                        <input className="input" type="number" min="0" step="any" aria-label="Price each (0 = free)" placeholder="Price each (0 = free)" value={r.price} onChange={(e) => setRow(r.key, { price: e.target.value })} />
                      </div>
                    </>
                  )}
                </div>
              ))}

              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="btn-secondary text-sm" onClick={() => setForm((f) => ({ ...f, rows: [...f.rows, newDiscountRow()] }))}>+ Add discount</button>
                <button type="button" className="btn-secondary text-sm" onClick={() => setForm((f) => ({ ...f, rows: [...f.rows, newGiftRow()] }))}>+ Add gift product</button>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <Switch on={form.isActive} onClick={() => setForm({ ...form, isActive: !form.isActive })} />
              <span className="text-sm font-medium text-gray-700">On sale (staff can sell it while billing)</span>
            </div>
            {editing && <p className="text-xs text-gray-400">Memberships already sold keep the benefits they were sold with.</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={save}>
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Plan"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog title={`Delete "${deleting.name}"?`} message="The plan will be permanently removed. This is only possible while no membership has been sold on it; otherwise switch it off." confirmLabel="Delete" busy={false} onConfirm={delPlan} onCancel={() => setDeleting(null)} />
      )}

      {cancelling && (
        <ConfirmDialog
          title="Cancel this membership?"
          message={`${cancelling.customerName || "The customer"}'s ${cancelling.planName} will stop working immediately. The money already paid is not refunded by this. You can reactivate it later.`}
          confirmLabel="Cancel membership"
          busy={busyId === cancelling.id}
          onConfirm={() => setStatus(cancelling, "CANCELLED")}
          onCancel={() => setCancelling(null)}
        />
      )}
    </>
  );
}
