import crypto from "crypto";

// Encrypts small secrets (like the WhatsApp server's API key) before they go into the database, so a database
// leak alone doesn't reveal them. The key is derived from JWT_SECRET (so changing JWT_SECRET makes old secrets
// unreadable — they must simply be entered again).
const PREFIX = "v1";

function key(): Buffer {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return crypto.scryptSync(s, "optibill-secret-box", 32);
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

/** The original text, or null when it can't be read (empty, tampered, or JWT_SECRET changed). */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null;
  const [v, iv, tag, data] = stored.split(":");
  if (v !== PREFIX || !iv || !tag || !data) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
