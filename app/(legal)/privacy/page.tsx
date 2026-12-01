import type { Metadata } from "next";
import { Contact, List, Meta, P, Page, Section } from "@/components/legal";

export const metadata: Metadata = { title: "Privacy Policy — OptiBill", description: "How OptiBill handles your data." };

export default function PrivacyPage() {
  return (
    <Page title="Privacy Policy">
      <Meta>
        Last Updated: December 2026
        <br />
        Effective Date: December 2026
      </Meta>

      <Section n={1} title="Information We Collect">
        <P>We collect:</P>
        <List
          items={[
            "Account information: name, email, phone number, business name",
            "Business data: customer records, bills, products, inventory",
            "Usage data: login times, features used (no keystroke logging)",
            "Technical data: IP address, browser type (for security)",
          ]}
        />
      </Section>

      <Section n={2} title="How We Use Your Information">
        <List
          items={[
            "To provide and improve the Service",
            "To send subscription renewal reminders",
            "To send technical support communications",
            "To generate anonymized usage statistics (never tied to your business data)",
          ]}
        />
      </Section>

      <Section n={3} title="Data Storage and Security">
        <P>
          Your data is stored in secure PostgreSQL databases hosted on Neon.tech (enterprise-grade cloud database) and served through Vercel&apos;s global network.
          We use encryption in transit (HTTPS) and at rest.
        </P>
      </Section>

      <Section n={4} title="WhatsApp Integration">
        <P>
          OptiBill can send WhatsApp messages to your customers on your behalf using your WhatsApp Business connection. We do not store message content after
          delivery. You are responsible for obtaining consent from customers before sending them messages.
        </P>
      </Section>

      <Section n={5} title="Data Sharing">
        <P>We do not sell, rent, or share your business data with third parties.</P>
        <P>Exceptions: legal obligations, fraud prevention, service providers under strict confidentiality agreements (e.g., hosting providers).</P>
      </Section>

      <Section n={6} title="Data Retention">
        <P>
          Your data is retained for the duration of your subscription plus 90 days after expiration. You can export all your data at any time from Settings →
          Export Data. After 90 days post-expiration, data may be permanently deleted.
        </P>
      </Section>

      <Section n={7} title="Your Rights">
        <P>You have the right to:</P>
        <List
          items={[
            "Access all your data (via Data Export feature)",
            "Request correction of inaccurate data",
            "Request deletion of your account and data",
            "Port your data to another service",
          ]}
        />
      </Section>

      <Section n={8} title="Cookies">
        <P>We use minimal cookies for authentication (secure, httpOnly). No advertising cookies or cross-site tracking.</P>
      </Section>

      <Section n={9} title="Changes to This Policy">
        <P>We will notify you of significant changes via email or in-app notification at least 7 days before they take effect.</P>
      </Section>

      <Section n={10} title="Contact">
        <Contact intro="For privacy concerns or data requests:" />
      </Section>
    </Page>
  );
}
