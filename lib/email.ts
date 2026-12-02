import { Resend } from "resend";
import { sendMail, smtpConfigured } from "@/lib/mail";

// Transactional email. In order of preference:
//   1. Resend (RESEND_API_KEY, from EMAIL_FROM; use onboarding@resend.dev for testing)
//   2. SMTP (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS), kept for deployments that already use it
//   3. Neither is set: the email is written to the server log instead, so everything still works in development.
// In production the log never contains a link or a password, only who it was for and what it was.

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The same text with secrets (a reset link, a temporary password) hidden: this is what may be logged. */
  logText?: string;
}

export type EmailResult = { ok: true; via: "resend" | "smtp" | "log" } | { ok: false; error: string };

export const emailConfigured = () => !!process.env.RESEND_API_KEY?.trim() || smtpConfigured();

const fromAddress = () => process.env.EMAIL_FROM?.trim() || "onboarding@resend.dev";

export async function sendEmail(m: EmailMessage): Promise<EmailResult> {
  try {
    const key = process.env.RESEND_API_KEY?.trim();
    if (key) {
      const { error } = await new Resend(key).emails.send({ from: fromAddress(), to: m.to, subject: m.subject, html: m.html, text: m.text });
      if (error) return { ok: false, error: `${error.name}: ${error.message}` };
      return { ok: true, via: "resend" };
    }
    if (smtpConfigured()) {
      await sendMail({ to: m.to, subject: m.subject, html: m.html, text: m.text });
      return { ok: true, via: "smtp" };
    }
    // No email provider configured: log it (development), without secrets in production
    const dev = process.env.NODE_ENV !== "production";
    console.log(`[email] (no RESEND_API_KEY / SMTP set, not sent) to=${m.to} subject="${m.subject}"${dev ? `\n${m.text}` : m.logText ? `\n${m.logText}` : ""}`);
    return { ok: true, via: "log" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
