import { createHash, randomUUID } from "crypto";

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
export const RESET_COOLDOWN_MS = 60 * 1000; // at most one email per minute per user

/** The emailed token is a random UUID; only its SHA-256 hash is stored, so a database leak can't be used to reset passwords. */
export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const newResetToken = () => {
  const raw = randomUUID();
  return { raw, hash: hashToken(raw) };
};
export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
