import { SignJWT, jwtVerify } from "jose";

export const COOKIE_NAME = "optibill_token";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

function secret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error("JWT_SECRET is not set");
  return new TextEncoder().encode(s);
}

export async function signToken(user: { id: number; username: string; role: string; mustChangePassword?: boolean }) {
  // `mcp` lets the middleware send a user who must change their password straight to /change-password
  return new SignJWT({ username: user.username, role: user.role, ...(user.mustChangePassword ? { mcp: true } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_SECONDS}s`)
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

export const cookieOptions = (secure: boolean) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: MAX_AGE_SECONDS,
});
