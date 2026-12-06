import { SignJWT, jwtVerify } from "jose";

export const COOKIE_NAME = "optibill_token";
// 30-day lifetime: staff use the app every day, so a 7-day window caused frequent "logged out" complaints.
// The tokenVersion mechanism (bumped on password change/reset) still ends old sessions immediately when needed.
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
// Refresh the cookie when this many seconds remain so active users never see the login page
export const REFRESH_THRESHOLD_SECONDS = 60 * 60 * 24 * 7; // refresh if < 7 days left

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function signToken(user: { id: number; username: string; role: string; mustChangePassword?: boolean; tokenVersion?: number }) {
  // `mcp` lets the middleware send a user who must change their password straight to /change-password
  // `tv` = the user's tokenVersion: a password change / reset raises it, which ends every older login
  return new SignJWT({ username: user.username, role: user.role, tv: user.tokenVersion ?? 0, ...(user.mustChangePassword ? { mcp: true } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
    .sign(secret());
}

/**
 * The OptiBill Companion app's token (a shop owner's Android phone that reads its own payment notifications). It is NOT a login: it carries
 * scope "companion" and no role, so the middleware and getSessionUser refuse it everywhere, and the one endpoint that accepts it
 * (/api/shop/payment-notification) checks the scope itself. `tv` is the user's tokenVersion: a password change ends it.
 */
export async function signCompanionToken(user: { id: number; username: string; tokenVersion: number }) {
  return new SignJWT({ username: user.username, tv: user.tokenVersion, scope: "companion" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime("365d")
    .sign(secret());
}

export async function verifyToken(token: string | undefined) {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    return payload;
  } catch {
    return null;
  }
}

/** "tampered" when the token is not one this app signed (a bad signature or garbage), as opposed to merely expired. */
export async function tokenProblem(token: string | undefined): Promise<"tampered" | null> {
  if (!token) return null;
  try {
    await jwtVerify(token, secret());
    return null;
  } catch (e) {
    const code = (e as { code?: string }).code;
    return code === "ERR_JWT_EXPIRED" ? null : "tampered";
  }
}

/** The login cookie: not readable by scripts (HttpOnly), only over https (Secure, when the request was https) and never sent on requests started by another site (SameSite=Strict). */
export const cookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: "strict" as const,
  secure,
  path: "/",
  maxAge: MAX_AGE_SECONDS,
});
