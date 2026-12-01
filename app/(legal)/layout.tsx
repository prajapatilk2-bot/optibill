import Link from "next/link";

// Public pages (Terms, Privacy): no sidebar and no app header. The <html> / <body> come from the root layout.
export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-2xl font-bold text-blue-600">OptiBill</h1>
        <Link href="/login" className="text-sm text-gray-500 hover:text-gray-700">
          ← Back to Login
        </Link>
      </div>
      {children}
      <footer className="mt-16 border-t pt-8 text-center text-sm text-gray-400">
        © {new Date().getFullYear()} OptiBill. All rights reserved. |{" "}
        <Link href="/terms" className="hover:text-gray-600">Terms</Link> |{" "}
        <Link href="/privacy" className="hover:text-gray-600">Privacy</Link>
      </footer>
    </div>
  );
}
