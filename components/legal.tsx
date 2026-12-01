// Small building blocks for the legal pages, plus the vendor's contact details (from environment variables).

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

/** The vendor's details. NEXT_PUBLIC_* names are the documented ones; the server-side VENDOR_* names already used elsewhere work too. */
export function vendor() {
  const whatsappDigits = (process.env.NEXT_PUBLIC_VENDOR_WHATSAPP || process.env.VENDOR_WHATSAPP || "").replace(/\D/g, "");
  return {
    name: (process.env.VENDOR_BUSINESS_NAME || process.env.NEXT_PUBLIC_VENDOR_BUSINESS_NAME || "").trim() || "OptiBill",
    email: (process.env.NEXT_PUBLIC_VENDOR_EMAIL || "").trim(),
    whatsapp: whatsappDigits.length >= 10 ? whatsappDigits : "",
    state: (process.env.NEXT_PUBLIC_VENDOR_STATE || "").trim(),
  };
}

/** Email and WhatsApp lines (a link each); a polite fallback when neither is configured */
export function Contact({ intro }: { intro: string }) {
  const v = vendor();
  return (
    <>
      <P>{intro}</P>
      {v.email || v.whatsapp ? (
        <ul className="space-y-1">
          {v.email && (
            <li>
              Email: <a className="text-blue-600 hover:underline" href={`mailto:${v.email}`}>{v.email}</a>
            </li>
          )}
          {v.whatsapp && (
            <li>
              WhatsApp: <a className="text-blue-600 hover:underline" href={`https://wa.me/${v.whatsapp}`} target="_blank" rel="noopener noreferrer">+{v.whatsapp}</a>
            </li>
          )}
        </ul>
      ) : (
        <P>Please contact the vendor who supplied you with OptiBill.</P>
      )}
    </>
  );
}
