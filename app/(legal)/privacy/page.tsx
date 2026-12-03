import type { Metadata } from "next";
import { List, Meta, P, Page, Section, ShopContact, shopFacts } from "@/components/legal";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { name } = await shopFacts();
  return { title: `Privacy Policy — ${name}`, description: `How ${name} handles your information.` };
}

export default async function PrivacyPage() {
  const f = await shopFacts();
  let n = 0;
  return (
    <Page title="Privacy Policy">
      <Meta>{f.name} · Last updated: December 2026</Meta>

      <Section n={++n} title="Who We Are">
        <P>
          {f.name} (&quot;the Shop&quot;, &quot;we&quot;) is an optical shop. We keep our customer records, bills and prescriptions in OptiBill, a billing software service
          that stores the data for us. This policy explains what we collect and what we do with it.
        </P>
      </Section>

      <Section n={++n} title="What Information We Collect">
        <List
          items={[
            "Your name, mobile number, and (if you give them) gender, date of birth and address",
            "Your eye-test details: prescriptions, the date of the test and notes made for your glasses or lenses",
            "Your bills: what you bought, the amounts, discounts, GST and how and when you paid (cash, UPI, card)",
            "Delivery details when you ask for home delivery: your address and how you will pay",
            "Messages we send you and the status of your orders",
          ]}
        />
      </Section>

      <Section n={++n} title="How We Use It">
        <List
          items={[
            "To prepare and bill your order, and to show you your bill and order status",
            "To remember your prescription so we can make your next pair correctly",
            "To send reminders: an unpaid balance, your order being ready, and your yearly eye checkup",
            "To deliver your order to your address when you ask for delivery",
            "To keep our accounts and meet tax and legal requirements (GST and record keeping)",
          ]}
        />
      </Section>

      <Section n={++n} title="WhatsApp and Messages">
        <P>
          If you gave us your mobile number and agreed to it, we use WhatsApp to send you your bill link, order updates, delivery updates and reminders. You can tell
          us at any time that you do not want these messages and we will stop.
        </P>
      </Section>

      <Section n={++n} title="We Do Not Sell Your Data">
        <P>
          We do not sell your personal information to anyone and we do not share it with third parties for their own marketing. It is shared only with the service
          providers needed to run our business (the software and hosting service that stores our records, and the messaging service that delivers our WhatsApp
          messages), or when the law requires it.
        </P>
      </Section>

      <Section n={++n} title="The OptiBill Platform">
        <P>
          Our records are kept on the OptiBill platform. OptiBill and its operator may access anonymized or aggregated data (for example, how many customers or bills a
          shop has) for platform operation, support, security and improving the service. They treat the data as confidential and use it only for those purposes.
        </P>
      </Section>

      <Section n={++n} title="How Long We Keep It and How We Protect It">
        <P>
          We keep your records for as long as needed to serve you and to meet legal and tax requirements. Access to our system needs a password, and different staff
          can see different things. Deleted records stay in a recycle bin for 30 days before they are removed for good.
        </P>
      </Section>

      <Section n={++n} title="Your Rights and Deleting Your Data">
        <P>
          You can ask us to show you the information we hold about you, to correct it, or to delete it. To make a request, contact the Shop using the details below.
          We will act on it within a reasonable time, except where the law requires us to keep a record (for example, a tax invoice).
        </P>
      </Section>

      <Section n={++n} title="Governing Law">
        <P>
          This policy is governed by the laws of India, including the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023.
        </P>
      </Section>

      <Section n={++n} title="Contact">
        <P>For questions or requests about your data:</P>
        <ShopContact f={f} />
      </Section>
    </Page>
  );
}
