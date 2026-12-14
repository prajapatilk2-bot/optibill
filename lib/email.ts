import { Resend } from "resend";
import { sendMail, smtpConfigured } from "@/lib/mail";

// Transactional email. In order of preference:
//   1. Resend (RESEND_API_KEY, from EMAIL_FROM; use onboarding@resend.dev for testing)
//   2. SMTP (SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS), kept for deployments that already use it
//   3. Neither is set: the email is written to the server log instead, so everything still works in development.
// In production the log never contains a link or a password, only who it was for and what it was.
//
// Environment variables a deployment needs to send email (each shop's Vercel project gets them from the vendor's deployment when it is created):
//   RESEND_API_KEY   the Resend API key (required for Resend)
//   EMAIL_FROM       the sender address, e.g. "OptiBill <noreply@yourdomain.com>" (onboarding@resend.dev works for testing only)
//   (or SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM for SMTP)
// With none of them set, a production deployment can't send: sendEmail answers { ok: false, error: "Email not configured" } and the callers
// show a plain message (a password change then simply asks for the current password, as there is no code to send).

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** The same text with secrets (a reset link, a temporary password) hidden: this is what may be logged. */
  logText?: string;
  /** Files to attach (a backup). Resend and SMTP both support them. */
  attachments?: { filename: string; content: Buffer }[];
}

export const EMAIL_NOT_CONFIGURED = "Email not configured";

export type EmailResult = { ok: true; via: "resend" | "smtp" | "log" } | { ok: false; error: string };

export const emailConfigured = () => !!process.env.RESEND_API_KEY?.trim() || smtpConfigured();

const fromAddress = () => process.env.EMAIL_FROM?.trim() || "onboarding@resend.dev";

export async function sendEmail(m: EmailMessage): Promise<EmailResult> {
  try {
    const key = process.env.RESEND_API_KEY?.trim();
    if (key) {
      const { error } = await new Resend(key).emails.send({ from: fromAddress(), to: m.to, subject: m.subject, html: m.html, text: m.text, ...(m.attachments?.length ? { attachments: m.attachments } : {}) });
      if (error) return { ok: false, error: `${error.name}: ${error.message}` };
      return { ok: true, via: "resend" };
    }
    if (smtpConfigured()) {
      await sendMail({ to: m.to, subject: m.subject, html: m.html, text: m.text, attachments: m.attachments });
      return { ok: true, via: "smtp" };
    }
    // No email provider configured
    const dev = process.env.NODE_ENV !== "production";
    if (!dev) {
      console.error("RESEND_API_KEY not set (and no SMTP settings): email not sent");
      return { ok: false, error: EMAIL_NOT_CONFIGURED };
    }
    // development: log it instead
    console.log(`[email] (no RESEND_API_KEY / SMTP set, not sent) to=${m.to} subject="${m.subject}"${dev ? `\n${m.text}` : m.logText ? `\n${m.logText}` : ""}`);
    return { ok: true, via: "log" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
