// Simple, clean HTML + plain-text emails (no images, so every mail client shows them the same).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function frame(shopName: string, body: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#111827">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:28px">
    <tr><td align="center" style="font-size:20px;font-weight:bold;color:#4338ca;padding-bottom:20px">${esc(shopName)}</td></tr>
    ${body}
  </table>
</td></tr></table></body></html>`;
}

const button = (href: string, label: string) =>
  `<tr><td align="center" style="padding-bottom:20px"><a href="${esc(href)}" style="background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 28px;border-radius:8px;display:inline-block">${esc(label)}</a></td></tr>`;

/** "Reset your password": a button with the single-use link (valid for 1 hour). */
export function passwordResetEmail(o: { shopName: string; userName: string; link: string }) {
  const html = frame(
    o.shopName,
    `<tr><td style="font-size:16px;font-weight:bold;padding-bottom:8px">Reset your password</td></tr>
    <tr><td style="font-size:14px;line-height:1.5;color:#374151;padding-bottom:20px">Hi ${esc(o.userName)}, we received a request to reset your password. Click the button below to choose a new one.</td></tr>
    ${button(o.link, "Reset password")}
    <tr><td style="font-size:12px;line-height:1.5;color:#6b7280">This link expires in <b>10 minutes</b> and can be used once. If you didn't ask for this, you can ignore this email: your password won't change.<br><br>Button not working? Copy this address into your browser:<br><span style="word-break:break-all;color:#4f46e5">${esc(o.link)}</span></td></tr>`
  );
  const text = `Hi ${o.userName},\n\nWe received a request to reset your ${o.shopName} password. Open this link to choose a new one (valid for 10 minutes, single use):\n\n${o.link}\n\nIf you didn't ask for this, ignore this email: your password won't change.`;
  return { html, text, logText: text.replace(o.link, "[reset link hidden]") };
}

/** "Your verification code": the 6-digit code that confirms a password change (valid for 10 minutes). */
export function passwordOtpEmail(o: { shopName: string; userName: string; code: string }) {
  const html = frame(
    o.shopName,
    `<tr><td style="font-size:16px;font-weight:bold;padding-bottom:8px">Confirm your password change</td></tr>
    <tr><td style="font-size:14px;line-height:1.5;color:#374151;padding-bottom:16px">Hi ${esc(o.userName)}, enter this code in OptiBill to finish changing your password.</td></tr>
    <tr><td align="center" style="padding-bottom:20px"><span style="display:inline-block;background:#f3f4f6;border-radius:8px;padding:12px 24px;font-size:30px;font-weight:bold;letter-spacing:8px;color:#111827">${esc(o.code)}</span></td></tr>
    <tr><td style="font-size:12px;line-height:1.5;color:#6b7280">This code expires in <b>10 minutes</b>. If you didn't try to change your password, ignore this email and consider changing it: your password has not been changed.</td></tr>`
  );
  const text = `Hi ${o.userName},\n\nYour ${o.shopName} verification code is ${o.code}. Enter it in OptiBill to finish changing your password. It expires in 10 minutes.\n\nIf you didn't try to change your password, ignore this email: your password has not been changed.`;
  return { html, text, logText: text.replace(o.code, "[code hidden]") };
}

/** "Welcome": the app address, the login and a temporary password (a new one must be chosen at the first login). */
export function welcomeEmail(o: { shopName: string; ownerName: string; appUrl: string; email: string; username: string; temporaryPassword: string }) {
  const row = (k: string, v: string) => `<tr><td style="padding:4px 0;font-size:14px;color:#6b7280;width:130px">${esc(k)}</td><td style="padding:4px 0;font-size:14px;font-weight:bold;color:#111827;word-break:break-all">${esc(v)}</td></tr>`;
  const html = frame(
    o.shopName,
    `<tr><td style="font-size:16px;font-weight:bold;padding-bottom:8px">Welcome to OptiBill!</td></tr>
    <tr><td style="font-size:14px;line-height:1.5;color:#374151;padding-bottom:16px">Hi ${esc(o.ownerName)}, your shop is ready. Here is how to sign in:</td></tr>
    <tr><td style="padding-bottom:16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border-radius:8px;padding:12px">
      ${row("App address", o.appUrl)}${row("Email", o.email)}${row("Username", o.username)}${row("Temporary password", o.temporaryPassword)}
    </table></td></tr>
    ${button(o.appUrl, "Open my app")}
    <tr><td style="font-size:12px;line-height:1.5;color:#6b7280">You can sign in with your email or your username. <b>You will be asked to set a new password on first login.</b> Please do not share this email.</td></tr>`
  );
  const text = `Hi ${o.ownerName},\n\nYour ${o.shopName} OptiBill app is ready.\n\nApp address: ${o.appUrl}\nEmail: ${o.email}\nUsername: ${o.username}\nTemporary password: ${o.temporaryPassword}\n\nYou will be asked to set a new password on first login. Please do not share this email.`;
  return { html, text, logText: text.replace(o.temporaryPassword, "[temporary password hidden]") };
}
