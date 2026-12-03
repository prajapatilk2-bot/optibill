import type { Metadata } from "next";
import { MISSING, Meta, P, Page, Section, ShopContact, shopFacts } from "@/components/legal";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await shopFacts();
  return { title: `Contact — ${name}`, description: `How to reach ${name}.` };
}

export default async function ContactPage() {
  const f = await shopFacts();
  const wa = f.phone !== MISSING ? f.phone.replace(/\D/g, "") : "";
  return (
    <Page title="Contact Us">
      <Meta>{f.name}</Meta>
      <Section n={1} title="Get in Touch">
        <P>Visit us, call us or send a message. For orders, bills, prescriptions, delivery or to ask us to correct or delete your information, please contact the Shop:</P>
        <ShopContact f={f} />
        {wa.length >= 10 && (
          <P>
            You can also message us on{" "}
            <a className="text-blue-600 hover:underline" href={`https://wa.me/${wa.length === 10 ? `91${wa}` : wa}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>.
          </P>
        )}
      </Section>
      <Section n={2} title="Your Information">
        <P>
          Read how we use your information in the <a href="/privacy" className="text-blue-600 hover:underline">Privacy Policy</a> and our{" "}
          <a href="/terms" className="text-blue-600 hover:underline">Terms of Service</a>.
        </P>
      </Section>
    </Page>
  );
}
