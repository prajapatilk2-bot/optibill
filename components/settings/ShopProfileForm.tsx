"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useShop } from "@/components/SessionContext";
import { useToast } from "@/components/Toast";

const MAX_SIDE = 320; // px — plenty for a receipt header, keeps the database small

/** Shrink any picked image to a small PNG (or JPEG if the PNG is still big) data URL. */
async function toLogoDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) throw new Error("Please choose a PNG or JPEG image");
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That image could not be read"));
      i.src = src;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0, w, h);
    let out = canvas.toDataURL("image/png");
    if (out.length > 300_000) {
      ctx.globalCompositeOperation = "destination-over"; // white background for JPEG
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      out = canvas.toDataURL("image/jpeg", 0.85);
    }
    return out;
  } finally {
    URL.revokeObjectURL(src);
  }
}

export default function ShopProfileForm() {
  const shop = useShop();
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    shopName: shop.shopName,
    tagline: shop.tagline ?? "",
    phone: shop.phone ?? "",
    address: shop.address ?? "",
  });
  const [logo, setLogo] = useState<string | null>(shop.logo);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function pickLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setLogo(await toLogoDataUrl(file));
    } catch (err) {
      toast.error((err as Error).message);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.shopName.trim()) return toast.error("Shop name is required");
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", json: { ...form, logo } });
      toast.success("Shop profile saved");
      router.refresh(); // re-reads the shop details for the sidebar etc.
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="card space-y-4 p-4 sm:p-5">
      <div>
        <p className="label">Shop logo</p>
        <div className="flex items-center gap-4">
          <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-lg border border-dashed border-gray-300 bg-gray-50">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="Logo preview" className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-3xl">👓</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()}>
              {logo ? "Change logo" : "Upload logo"}
            </button>
            {logo && (
              <button type="button" className="btn-secondary" onClick={() => setLogo(null)}>
                Remove
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickLogo} />
          </div>
        </div>
        <p className="mt-1 text-xs text-gray-500">PNG or JPEG. It is shrunk automatically. Click Save to apply.</p>
      </div>

      <div>
        <label className="label" htmlFor="s-name">Shop name *</label>
        <input id="s-name" className="input" value={form.shopName} onChange={set("shopName")} maxLength={80} />
      </div>
      <div>
        <label className="label" htmlFor="s-tag">Tagline</label>
        <input id="s-tag" className="input" value={form.tagline} onChange={set("tagline")} maxLength={120} placeholder="Optional, e.g. Clear vision, clear choice" />
      </div>
      <div>
        <label className="label" htmlFor="s-phone">Phone number</label>
        <input id="s-phone" className="input" type="tel" value={form.phone} onChange={set("phone")} maxLength={30} />
      </div>
      <div>
        <label className="label" htmlFor="s-addr">Address</label>
        <textarea id="s-addr" className="input" rows={3} value={form.address} onChange={set("address")} maxLength={500} />
      </div>
      <p className="text-xs text-gray-500">Shown in the app, on PDF bills, in WhatsApp messages and on the customer tracking page.</p>
      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
      </div>
    </form>
  );
}
