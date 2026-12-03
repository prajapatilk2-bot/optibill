import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { COOKIE_NAME, signCompanionToken, verifyToken } from "@/lib/auth";
import { getShop } from "@/lib/shop";
import { POST as login } from "@/app/api/auth/login/route";

export const dynamic = "force-dynamic";

// PUBLIC: the Android companion app signs in with the shop owner's username and password (the SAME checks, lockouts and security log as the web login:
// this simply runs that login and, if it succeeded, swaps the cookie for a companion token). Body { username, password }.
// Reply { token, shopName, userName }. The token can only report payment notifications (see /api/shop/payment-notification); it ends when the password changes.
export async function POST(req: NextRequest) {
  const r = await login(req);
  if (!r.ok) return r; // wrong password / locked / throttled: exactly the login's own answer
  const cookie = r.cookies.get(COOKIE_NAME)?.value;
  const payload = await verifyToken(cookie);
  const id = Number(payload?.sub);
  const user = Number.isInteger(id) ? await prisma.user.findUnique({ where: { id } }) : null;
  if (!user) return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  if (user.mustChangePassword) return NextResponse.json({ error: "Please sign in to OptiBill in your browser and set a new password first." }, { status: 403 });
  if (user.role === "MASTER_ADMIN") return NextResponse.json({ error: "This account has no shop." }, { status: 403 });
  const shop = await getShop();
  return NextResponse.json({ token: await signCompanionToken(user), shopName: shop.shopName, userName: user.name });
}
