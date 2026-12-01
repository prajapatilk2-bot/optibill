import type { Metadata } from "next";
import { Contact, List, Meta, P, Page, Section, vendor } from "@/components/legal";

export const metadata: Metadata = { title: "Terms of Service — OptiBill", description: "The terms for using OptiBill." };

export default function TermsPage() {
  const v = vendor();
  return (
    <Page title="Terms of Service">
      <Meta>Last Updated: December 2026</Meta>

      <Section n={1} title="Acceptance of Terms">
        <P>
          By accessing or using OptiBill (&quot;the Service&quot;), you agree to be bound by these Terms of Service. If you are using the Service on behalf of a
          business, you represent that you have authority to bind that business to these terms.
        </P>
      </Section>

      <Section n={2} title="Description of Service">
        <P>
          OptiBill is a cloud-based billing and inventory management software designed for optical shops and retail businesses in India. The Service includes bill
          generation, GST management, inventory tracking, supplier management, customer records, and business reporting features.
        </P>
      </Section>

      <Section n={3} title="User Accounts">
        <P>
          You are responsible for maintaining the confidentiality of your login credentials. You agree to notify us immediately of any unauthorized access to your
          account. Each subscription covers one retail location.
        </P>
      </Section>

      <Section n={4} title="Subscription Terms">
        <List
          items={[
            "Subscriptions are offered on a monthly or annual basis",
            "A free trial period is provided for new accounts",
            "Subscription fees are due at the start of each billing period",
            "We reserve the right to suspend access for non-payment with 7 days notice",
            "Suspended accounts retain all data for 90 days after suspension",
            "No refunds for partial subscription periods",
          ]}
        />
      </Section>

      <Section n={5} title="Data and Privacy">
        <P>
          Your business data belongs to you. We store it securely and do not sell or share it with third parties. See our{" "}
          <a href="/privacy" className="text-blue-600 hover:underline">Privacy Policy</a> for full details.
        </P>
      </Section>

      <Section n={6} title="Acceptable Use">
        <P>You agree not to:</P>
        <List
          items={[
            "Use the Service for any unlawful purpose",
            "Attempt to gain unauthorized access to any part of the Service",
            "Reverse engineer or copy any part of the software",
            "Resell or sublicense the Service without written permission",
          ]}
        />
      </Section>

      <Section n={7} title="Intellectual Property">
        <P>
          OptiBill and all related software, designs, and content are owned by {v.name}. You are granted a limited, non-transferable license to use the Service
          during your subscription period.
        </P>
      </Section>

      <Section n={8} title="Limitation of Liability">
        <P>
          The Service is provided &quot;as is.&quot; We are not liable for any indirect, incidental, or consequential damages. Our maximum liability is limited to
          the subscription fees paid in the last 3 months.
        </P>
      </Section>

      <Section n={9} title="Termination">
        <P>
          We may suspend or terminate your account for violation of these terms. You may cancel your subscription at any time. Data export is available before
          termination.
        </P>
      </Section>

      <Section n={10} title="Governing Law">
        <P>
          These terms are governed by the laws of India. Any disputes shall be resolved in the courts of {v.state || "the state where the vendor is registered"}, India.
        </P>
      </Section>

      <Section n={11} title="Contact">
        <Contact intro="For questions about these terms:" />
      </Section>
    </Page>
  );
}
