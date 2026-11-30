import nodemailer from "nodemailer";
import type { Attachment } from "nodemailer/lib/mailer";

// SMTP settings come from the environment: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
export const smtpConfigured = () => !!(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_USER && process.env.SMTP_PASS);

export async function sendMail(o: { to: string; subject: string; html: string; text: string; attachments?: Attachment[] }) {
  const port = Number(process.env.SMTP_PORT);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465, // 465 = implicit TLS; 587 uses STARTTLS
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, ...o });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Clean HTML + plain-text password-reset email with the shop logo, a button and the expiry notice. */
export function resetEmail(o: { shopName: string; logoDataUrl: string | null; link: string; userName: string }) {
  const logo = o.logoDataUrl ? /^data:image\/(png|jpeg);base64,(.+)$/.exec(o.logoDataUrl) : null;
  // Mail clients block data: images, so the logo travels as an inline (cid) attachment
  const attachments: Attachment[] = logo ? [{ filename: `logo.${logo[1] === "jpeg" ? "jpg" : "png"}`, content: Buffer.from(logo[2], "base64"), cid: "shoplogo" }] : [];
  const html = `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:28px">
    <tr><td align="center" style="padding-bottom:8px">${logo ? '<img src="cid:shoplogo" alt="" style="max-height:64px;max-width:200px">' : ""}</td></tr>
    <tr><td align="center" style="font-size:20px;font-weight:bold;color:#4338ca;padding-bottom:20px">${esc(o.shopName)}</td></tr>
    <tr><td style="font-size:16px;font-weight:bold;padding-bottom:8px">Reset your password</td></tr>
    <tr><td style="font-size:14px;line-height:1.5;color:#374151;padding-bottom:20px">Hi ${esc(o.userName)}, we received a request to reset your password. Click the button below to choose a new one.</td></tr>
    <tr><td align="center" style="padding-bottom:20px"><a href="${esc(o.link)}" style="background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 28px;border-radius:8px;display:inline-block">Reset password</a></td></tr>
    <tr><td style="font-size:12px;line-height:1.5;color:#6b7280">This link expires in <b>1 hour</b> and can be used once. If you didn't ask for this, you can ignore this email — your password won't change.<br><br>Button not working? Copy this address into your browser:<br><span style="word-break:break-all;color:#4f46e5">${esc(o.link)}</span></td></tr>
  </table>
</td></tr></table></body></html>`;
  const text = `Hi ${o.userName},\n\nWe received a request to reset your ${o.shopName} password. Open this link to choose a new one (valid for 1 hour, single use):\n\n${o.link}\n\nIf you didn't ask for this, ignore this email — your password won't change.`;
  return { html, text, attachments };
}
