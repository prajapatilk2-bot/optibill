import { getShop } from "@/lib/shop";
import { cityFromAddress } from "@/lib/masterAccess";
import type { ShopInfo } from "@/lib/types";

// Building blocks for the public legal pages (/terms, /privacy, /contact). They speak for THE SHOP: its name, logo and contact details come
// from Settings → Shop; whatever the shop has not filled in shows "[Contact your shop]".

export const MISSING = "[Contact your shop]";
export const orMissing = (v: string | null | undefined) => (v && v.trim() ? v.trim() : MISSING);

export interface ShopFacts {
  shop: ShopInfo;
  name: string;
  address: string;
  phone: string;
  email: string;
  city: string;
  deliveryOn: boolean;
}

/** The shop's details for the legal text, read on the server on every request. */
export async function shopFacts(): Promise<ShopFacts> {
  const shop = await getShop();
  return {
    shop,
    name: shop.shopName,
    address: orMissing(shop.address),
    phone: orMissing(shop.phone),
    email: orMissing(shop.email),
    city: orMissing(cityFromAddress(shop.address)),
    deliveryOn: shop.deliveryEnabled,
  };
}

export function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className="text-gray-700">
      <h1 className="mb-2 text-3xl font-bold text-gray-900">{title}</h1>
      {children}
    </article>
  );
}

export const Meta = ({ children }: { children: React.ReactNode }) => <p className="mb-8 text-sm text-gray-500">{children}</p>;

export function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl font-semibold text-gray-900">
        {n}. {title}
      </h2>
      <div className="space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

export const P = ({ children }: { children: React.ReactNode }) => <p>{children}</p>;

export const List = ({ items }: { items: React.ReactNode[] }) => (
  <ul className="list-disc space-y-1.5 pl-6">
    {items.map((it, i) => (
      <li key={i}>{it}</li>
    ))}
  </ul>
);

/** The shop's address / phone / email as a list (a link for the email and the phone when they are filled in) */
export function ShopContact({ f }: { f: ShopFacts }) {
  const digits = f.phone.replace(/[^\d+]/g, "");
  return (
    <ul className="space-y-1">
      <li><b>{f.name}</b></li>
      <li>Address: {f.address}</li>
      <li>Phone: {f.phone !== MISSING ? <a className="text-blue-600 hover:underline" href={`tel:${digits}`}>{f.phone}</a> : f.phone}</li>
      <li>Email: {f.email !== MISSING ? <a className="text-blue-600 hover:underline" href={`mailto:${f.email}`}>{f.email}</a> : f.email}</li>
    </ul>
  );
}
