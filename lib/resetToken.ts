import { createHash, randomBytes } from "crypto";

export const RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const RESET_COOLDOWN_MS = 60 * 1000; // at most one email per minute per user

/** The emailed token is 32 random bytes (64 hex characters); only its SHA-256 hash is stored, so a database leak can't be used to reset passwords. */
export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
export const newResetToken = () => {
  const raw = randomBytes(32).toString("hex");
  return { raw, hash: hashToken(raw) };
};
/** A well-formed token (also the older UUID style, so links sent just before this change keep working for their hour). */
export const isUuid = (v: string) => /^[0-9a-f]{64}$/i.test(v) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
