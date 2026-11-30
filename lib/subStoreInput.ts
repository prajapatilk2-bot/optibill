import { HttpError, requiredStr } from "@/lib/http";
import { optionalText } from "@/lib/users";
import { MAX_FAVICON_CHARS, MAX_LOGO_CHARS, parseImageDataUrl } from "@/lib/imageInput";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validated branch fields from the Settings → Sub-Stores form. */
export function parseSubStoreBody(body: Record<string, unknown>) {
  const email = optionalText(body.email, 120, "Email");
  if (email && !EMAIL.test(email)) throw new HttpError(400, "Enter a valid email address");
  return {
    name: requiredStr(body.name, "Name"),
    tagline: optionalText(body.tagline, 120, "Tagline"),
    address: optionalText(body.address, 500, "Address"),
    phone: optionalText(body.phone, 30, "Phone"),
    email: email?.toLowerCase() ?? null,
    gstNumber: optionalText(body.gstNumber, 30, "GST number")?.toUpperCase() ?? null,
    logoBase64: parseImageDataUrl(body.logoBase64, "Logo", MAX_LOGO_CHARS),
    faviconBase64: parseImageDataUrl(body.faviconBase64, "Favicon", MAX_FAVICON_CHARS),
  };
}
