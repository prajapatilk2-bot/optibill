import { prisma } from "@/lib/db";
import { createNotification, N_PAYMENT_AUTO_CONFIRMED } from "@/lib/whatsappAlerts";
import { rupees } from "@/lib/whatsapp";
import crypto from "crypto";

export const dynamic = "force-dynamic";

/*
 * POST /api/whatsapp-payment/auto-detect
 *
 * Called ONLY by the WhatsApp bridge (whatsapp-bridge/index.js) when it detects a UPI payment receipt
 * message arriving on the shop owner's WhatsApp. The bridge signs every request with HMAC-SHA256
 * (using the shared BRIDGE_CALLBACK_SECRET) so we can verify it truly came from our bridge.
 *
 * Body: { sessionId, from, name, text, amount, at }
 *   - sessionId: the shop's WhatsApp session ID (from the bridge)
 *   - from: sender's phone digits (e.g. "918888888888") — the payment app / bank sending the receipt
 *   - name: WhatsApp display name of the sender (may be null)
 *   - text: the receipt message text (up to 500 chars, stripped by bridge)
 *   - amount: extracted rupee amount (number, e.g. 500 or 1250.50)
 *   - at: epoch ms when the message arrived
 *
 * What we do:
 *   1. Verify HMAC signature (reject silently if wrong — not our bridge)
 *   2. Find the most recent PENDING payment for this exact amount (within last 35 minutes to give 5 min buffer)
 *   3. Auto-confirm it with confirmedVia = 'whatsapp'
 *   4. Create a bell notification so the shop sees it happened
 *
 * Amount matching: amounts must match to within 1 paisa (0.01). If multiple pending payments match the
 * same amount we take the most recent one — the probability of two customers owing exactly the same
 * amount at the same minute is very low in a typical optical shop.
 *
 * CRITICAL: This endpoint MUST be reliable. A false positive (auto-confirming when no payment arrived)
 * would be worse than missing an auto-detect. The shop always gets a notification to verify.
 */

const CALLBACK_SECRET = (process.env.BRIDGE_CALLBACK_SECRET ?? "").trim();

/** Constant-time HMAC verification. Returns true only when the signature matches. */
function verifySignature(body: string, header: string | null): boolean {
  if (!CALLBACK_SECRET || !header) return false;
  if (!header.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  if (given.length !== 32) return false; // SHA-256 is always 32 bytes
  const expected = crypto.createHmac("sha256", CALLBACK_SECRET).update(body).digest();
  try {
    return crypto.timingSafeEqual(given, expected);
  } catch {
    return false;
  }
}

export async function POST(req: Request): Promise<Response> {
  // Read raw body for signature verification (must happen before JSON.parse)
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return new Response(null, { status: 400 });
  }

  const sig = req.headers.get("x-optibill-signature");
  if (!verifySignature(rawBody, sig)) {
    // Not from our bridge. Return 200 so a misconfigured bridge doesn't retry endlessly,
    // but log it so we notice during debugging.
    console.warn("[whatsapp-auto-detect] signature mismatch — request ignored");
    return new Response(JSON.stringify({ ok: false, reason: "signature" }), { status: 200, headers: { "content-type": "application/json" } });
  }

  let body: { sessionId?: unknown; from?: unknown; name?: unknown; text?: unknown; amount?: unknown; at?: unknown };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response(null, { status: 400 });
  }

  const amount = typeof body.amount === "number" && body.amount > 0 ? body.amount : null;
  const text = typeof body.text === "string" ? body.text : "";
  const senderName = typeof body.name === "string" ? body.name.trim() : null;

  if (!amount) {
    return new Response(JSON.stringify({ ok: false, reason: "no_amount" }), { status: 200, headers: { "content-type": "application/json" } });
  }

  // Look for the most recent pending payment whose amount matches (to within 1 paisa), not yet expired,
  // created within the last 35 minutes (30 min validity + 5 min grace).
  const windowStart = new Date(Date.now() - 35 * 60_000);
  try {
    const matches = await prisma.pendingPayment.findMany({
      where: {
        status: "pending",
        createdAt: { gte: windowStart },
        // Prisma doesn't support float range natively in a simple equals, so we filter in JS below.
        // Using a broad createdAt filter here limits the scan to only recent rows.
      },
      orderBy: { createdAt: "desc" },
      take: 20, // upper bound — a busy shop won't have more than a handful at once
    });

    // Find the best match: same amount to within 1 paisa, most recent first.
    const match = matches.find((r: { amount: number }) => Math.abs(r.amount - amount) < 0.01);
    if (!match) {
      // No matching pending payment — could be a past receipt, a different shop amount, or timing.
      console.log(`[whatsapp-auto-detect] no pending payment found for ₹${amount} (${matches.length} candidates checked)`);
      return new Response(JSON.stringify({ ok: true, matched: false }), { status: 200, headers: { "content-type": "application/json" } });
    }

    // Race-safe: only the writer that changes status from pending wins.
    const updated = await prisma.pendingPayment.updateMany({
      where: { id: match.id, status: "pending" },
      data: {
        status: "shop_verified",
        paidAt: new Date(),
        confirmedVia: "whatsapp",
      },
    });

    if (updated.count === 0) {
      // Another path (companion app, manual confirm) already won — that is fine.
      return new Response(JSON.stringify({ ok: true, matched: false, reason: "already_confirmed" }), { status: 200, headers: { "content-type": "application/json" } });
    }

    // Notify the shop: auto-detected, check the bell.
    const customerLabel = match.customerName?.trim() || "Customer";
    const senderLabel = senderName ? ` (sent by ${senderName})` : "";
    await createNotification(
      N_PAYMENT_AUTO_CONFIRMED,
      `✅ ${rupees(amount)} from ${customerLabel} auto-confirmed via WhatsApp payment receipt${senderLabel}. Verify in your UPI app.`
    );

    console.log(`[whatsapp-auto-detect] auto-confirmed payment ${match.id} for ₹${amount} (${customerLabel})`);
    return new Response(JSON.stringify({ ok: true, matched: true, paymentId: match.id }), { status: 200, headers: { "content-type": "application/json" } });
  } catch (err) {
    // Database error — log it but return 200 so the bridge doesn't retry and flood us.
    console.error("[whatsapp-auto-detect] db error:", err instanceof Error ? err.message : err);
    return new Response(JSON.stringify({ ok: false, reason: "db_error" }), { status: 200, headers: { "content-type": "application/json" } });
  }
}
