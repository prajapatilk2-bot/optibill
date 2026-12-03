"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { FAVICON_IMAGE, ICON_IMAGE, LOGO_IMAGE } from "@/lib/imageUpload";
import { shopAppIconUrl } from "@/lib/favicon";
import { useShop, useUser } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";
import ImageField from "@/components/ImageField";
import LicenseKeyInfo from "@/components/settings/LicenseKeyInfo";

export default function ShopProfileForm() {
  const shop = useShop();
  const isMaster = useUser().role === "MASTER_ADMIN"; // the vendor's own deployment keeps the OptiBill icon
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({
    shopName: shop.shopName,
    tagline: shop.tagline ?? "",
    email: shop.email ?? "",
    phone: shop.phone ?? "",
    address: shop.address ?? "",
    gstNumber: shop.gstNumber ?? "",
  });
  const [logo, setLogo] = useState<string | null>(shop.logo);
  const [favicon, setFavicon] = useState<string | null>(shop.favicon);
  // App icon: shown from /api/favicon until a new one is picked; only sent when it was changed (it is a big image)
  const [icon, setIcon] = useState<string | null>(shop.shopAppIconVersion ? shopAppIconUrl(shop.shopAppIconVersion) : null);
  const [iconChanged, setIconChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.shopName.trim()) return toast.error("Shop name is required");
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", json: { ...form, logo, faviconBase64: favicon, ...(iconChanged ? { shopAppIcon: icon } : {}) } });
      setIconChanged(false);
      toast.success("Shop profile saved");
      router.refresh(); // re-reads the shop details for the sidebar, tab icon etc.
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-4 sm:p-5">
      <ImageField label="Shop logo" value={logo} onChange={setLogo} limits={LOGO_IMAGE} hint="PNG or JPEG. It is shrunk automatically. Click Save to apply." />
      {!isMaster && (
        <ImageField
          label="App Icon (for home screen & browser tab)"
          value={icon}
          onChange={(v) => {
            setIcon(v);
            setIconChanged(true);
          }}
          limits={ICON_IMAGE}
          maxFileBytes={2 * 1024 * 1024}
          accept="image/png,image/jpeg,image/webp"
          previewClass="h-24 w-24"
          hint="Square image, minimum 192×192px. PNG or JPG (up to 2 MB). It is resized to 512×512. It becomes the browser tab icon and the icon on the home screen when this app is added to a phone. Click Save to apply."
        />
      )}
      <ImageField
        label="Favicon (browser tab icon)"
        value={favicon}
        onChange={setFavicon}
        limits={FAVICON_IMAGE}
        accept="image/png,image/jpeg,image/x-icon,image/vnd.microsoft.icon,.ico"
        previewClass="h-12 w-12"
        hint=".ico, .png or .jpg — a small square image (up to 64×64) works best. It is resized automatically. Used only when no App Icon is set. Without either, a default glasses icon is used."
      />

      <div>
        <label className="label" htmlFor="s-name">Shop name *</label>
        <input id="s-name" className="input" value={form.shopName} onChange={set("shopName")} maxLength={80} />
      </div>
      <div>
        <label className="label" htmlFor="s-tag">Tagline</label>
        <input id="s-tag" className="input" value={form.tagline} onChange={set("tagline")} maxLength={120} placeholder="Optional, e.g. Clear vision, clear choice" />
      </div>
      <div>
        <label className="label" htmlFor="s-email">Contact email</label>
        <input id="s-email" className="input" type="email" autoCapitalize="none" value={form.email} onChange={set("email")} maxLength={120} placeholder="Optional — shown on the Contact page" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="s-phone">Phone number</label>
          <input id="s-phone" className="input" type="tel" value={form.phone} onChange={set("phone")} maxLength={30} />
        </div>
        <div>
          <label className="label" htmlFor="s-gst">GST number</label>
          <input id="s-gst" className="input uppercase" value={form.gstNumber} onChange={set("gstNumber")} maxLength={30} placeholder="Optional" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="s-addr">Address</label>
        <textarea id="s-addr" className="input" rows={3} value={form.address} onChange={set("address")} maxLength={500} />
      </div>
      <p className="text-xs text-gray-500">Shown in the app, on PDF bills, in WhatsApp messages and on the customer tracking page.</p>
      <LicenseKeyInfo />
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
      </div>
    </form>
  );
}
