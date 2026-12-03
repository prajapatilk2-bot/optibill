import Link from "next/link";
import { shopFacts } from "@/components/legal";

export const dynamic = "force-dynamic";

// Public pages (Terms, Privacy, Contact): no sidebar and no app header, branded with the shop's name and logo. <html> / <body> come from the root layout.
export default async function LegalLayout({ children }: { children: React.ReactNode }) {
  const { shop, name } = await shopFacts();
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {shop.logo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shop.logo} alt={`${name} logo`} className="h-12 w-12 shrink-0 rounded object-contain" />
          )}
          <h1 className="truncate text-2xl font-bold text-blue-600">{name}</h1>
        </div>
        <Link href="/login" className="shrink-0 text-sm text-gray-500 hover:text-gray-700">← Back to Login</Link>
      </div>
      {children}
      <footer className="mt-16 border-t pt-8 text-center text-sm text-gray-400">
        © {new Date().getFullYear()} {name}. All rights reserved. |{" "}
        <Link href="/terms" className="hover:text-gray-600">Terms</Link> |{" "}
        <Link href="/privacy" className="hover:text-gray-600">Privacy</Link> |{" "}
        <Link href="/contact" className="hover:text-gray-600">Contact</Link>
      </footer>
    </div>
  );
}
