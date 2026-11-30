import { prisma } from "@/lib/db";
import { handle, ok, readJson, requiredStr, round2, HttpError } from "@/lib/http";
import { requireUser } from "@/lib/session";
import { getShop } from "@/lib/shop";
import { optionalText } from "@/lib/users";

export const dynamic = "force-dynamic";

const MAX_LOGO_CHARS = 450_000; // ~330 KB of image; the browser shrinks logos well below this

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
  if ("logo" in body) {
    if (body.logo === null || body.logo === "") data.logo = null;
    else if (typeof body.logo === "string" && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(body.logo)) {
      if (body.logo.length > MAX_LOGO_CHARS) throw new HttpError(400, "Logo image is too large");
      data.logo = body.logo;
    } else throw new HttpError(400, "Logo must be a PNG or JPEG image");
  }
  if ("deliveryEnabled" in body) data.deliveryEnabled = body.deliveryEnabled === true;
  if ("deliveryPerKm" in body) data.deliveryPerKm = num(body.deliveryPerKm, "Per-km charge");
  if ("deliveryMinOrder" in body) {
    data.deliveryMinOrder = body.deliveryMinOrder === null || body.deliveryMinOrder === "" ? null : num(body.deliveryMinOrder, "Minimum order amount");
  }
  if ("deliveryNote" in body) data.deliveryNote = optionalText(body.deliveryNote, 1000, "Delivery note");

  await prisma.shopSettings.upsert({ where: { id: 1 }, update: data, create: { id: 1, ...data } });
  return ok(await getShop());
});
