import type { Metadata } from "next";
import { List, Meta, P, Page, Section, ShopContact, shopFacts } from "@/components/legal";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await shopFacts();
  return { title: `Terms of Service — ${name}`, description: `The terms for buying from ${name}.` };
}

export default async function TermsPage() {
  const f = await shopFacts();
  let n = 0;
  return (
    <Page title="Terms of Service">
      <Meta>{f.name} · Last updated: December 2026</Meta>

      <Section n={++n} title="Acceptance of Terms">
        <P>
          By buying from {f.name} (&quot;the Shop&quot;), placing an order, or using the Shop&apos;s order-tracking page and bills, you agree to these Terms of Service.
          If you do not agree, please do not use these services.
        </P>
      </Section>

      <Section n={++n} title="Orders, Bills and Prescriptions">
        <List
          items={[
            "Every order is recorded on a bill with its own number. Please check the bill when you receive it and tell the Shop at once about any mistake.",
            "Spectacles, lenses and other items made to your prescription are prepared from the prescription you give us. The Shop cannot be responsible for a prescription that is out of date or incorrect.",
            "Prices include GST where the bill says so.",
          ]}
        />
      </Section>

      <Section n={++n} title="The Shop's Right to Collect Payment">
        <P>
          The Shop is entitled to receive the full price of the goods and services on your bill. The Shop may ask for an advance when you place an order and may
          keep the goods until the balance has been paid. Payments are accepted in cash, by UPI and by card, and are recorded on your bill.
        </P>
      </Section>

      <Section n={++n} title="Customer's Payment Obligations">
        <List
          items={[
            "You agree to pay the balance shown on your bill by the due date mentioned on it, or at the latest when you collect your order.",
            "A UPI payment is confirmed only after the Shop has seen the money in its account. A payment you report on the tracking page is a claim until the Shop confirms it.",
            "The Shop may send you reminders about unpaid balances and checkups by WhatsApp or phone.",
            "Made-to-order items (such as prescription lenses) cannot normally be cancelled or refunded once work has started.",
          ]}
        />
      </Section>

      {f.deliveryOn && (
        <Section n={++n} title="Delivery">
          <List
            items={[
              "Home delivery is available for some orders once they are ready. The delivery charge is shown before you confirm your request.",
              "You must give a complete and correct address. The Shop is not responsible for delay or failure caused by a wrong address or because nobody is available to receive the order.",
              "If you choose cash on delivery, the balance and delivery charge are collected when the order reaches you.",
              "Please check the items when they arrive and tell the Shop immediately about any damage.",
              "Delivery times are estimates, not guarantees.",
            ]}
          />
        </Section>
      )}

      <Section n={++n} title="Returns and Warranty">
        <P>
          Any warranty on frames, lenses or other items is the manufacturer&apos;s or the Shop&apos;s as told to you at the time of sale. Damage from misuse, accidents or
          wear is not covered. Please ask the Shop for the details that apply to your purchase.
        </P>
      </Section>

      <Section n={++n} title="Limitation of Liability">
        <P>
          To the extent permitted by law, the Shop is not liable for any indirect or consequential loss. The Shop&apos;s total liability for any claim is limited to the
          amount you paid for the item or service the claim is about. Nothing here limits any right you have under the Consumer Protection Act, 2019.
        </P>
      </Section>

      <Section n={++n} title="Your Data">
        <P>
          How the Shop uses your information is explained in our <a href="/privacy" className="text-blue-600 hover:underline">Privacy Policy</a>.
        </P>
      </Section>

      <Section n={++n} title="Changes to These Terms">
        <P>The Shop may update these terms from time to time. The version on this page is the one that applies.</P>
      </Section>

      <Section n={++n} title="Governing Law and Jurisdiction">
        <P>
          These terms are governed by the laws of India. Any dispute is subject to the jurisdiction of the courts at <b>{f.city}</b>, India.
        </P>
      </Section>

      <Section n={++n} title="Contact">
        <P>For questions about these terms, contact the Shop:</P>
        <ShopContact f={f} />
      </Section>
    </Page>
  );
}
