import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, round2, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getShop } from "@/lib/shop";
import { optionalText } from "@/lib/users";
import { MAX_FAVICON_CHARS, MAX_LOGO_CHARS, parseImageDataUrl } from "@/lib/imageInput";
import { isValidUpiId } from "@/lib/upi";

export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  await requireUser();
  return ok(await getShop());
});

const num = (v: unknown, label: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new HttpError(400, `${label} must be a number, 0 or more`);
  return round2(n);
};

// Partial update: send only the fields you want to change. Super Admin only.
export const PUT = handle(async (req: Request) => {
  await requireUser("SUPER_ADMIN");
  const body = await readJson(req);
  const data: Record<string, unknown> = {};

  if ("shopName" in body) {
    const name = requiredStr(body.shopName, "Shop name");
    if (name.length > 80) throw new HttpError(400, "Shop name is too long");
    data.shopName = name;
  }
  if ("tagline" in body) data.tagline = optionalText(body.tagline, 120, "Tagline");
  if ("phone" in body) data.phone = optionalText(body.phone, 30, "Phone");
  if ("address" in body) data.address = optionalText(body.address, 500, "Address");
  if ("logo" in body) data.logo = parseImageDataUrl(body.logo, "Logo", MAX_LOGO_CHARS);
  if ("faviconBase64" in body) data.faviconBase64 = parseImageDataUrl(body.faviconBase64, "Favicon", MAX_FAVICON_CHARS);
  if ("gstNumber" in body) data.gstNumber = optionalText(body.gstNumber, 30, "GST number")?.toUpperCase() ?? null;
  // Payments: free UPI QR codes
  if ("upiId" in body) {
    const id = optionalText(body.upiId, 80, "UPI ID");
    if (id && !isValidUpiId(id)) throw new HttpError(400, "Enter a valid UPI ID, like shopname@upi");
    data.upiId = id;
  }
  if ("upiName" in body) data.upiName = optionalText(body.upiName, 60, "UPI name");
  if ("upiQrEnabled" in body) data.upiQrEnabled = body.upiQrEnabled === true;
  if ("deliveryEnabled" in body) data.deliveryEnabled = body.deliveryEnabled === true;
  if ("deliveryPerKm" in body) data.deliveryPerKm = num(body.deliveryPerKm, "Per-km charge");
  if ("deliveryMinOrder" in body) {
    data.deliveryMinOrder = body.deliveryMinOrder === null || body.deliveryMinOrder === "" ? null : num(body.deliveryMinOrder, "Minimum order amount");
  }
  if ("deliveryNote" in body) data.deliveryNote = optionalText(body.deliveryNote, 1000, "Delivery note");

  // A QR code needs somewhere to send the money.
  if (data.upiQrEnabled === true) {
    const current = await prisma.shopSettings.findUnique({ where: { id: 1 }, select: { upiId: true } });
    if (!("upiId" in data ? data.upiId : current?.upiId)) throw new HttpError(400, "Enter your UPI ID before turning the QR code on");
  }
  await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  return ok(await getShop());
});
