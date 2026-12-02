import { HttpError } from "@/lib/http";

/**
 * Validates an uploaded image sent as a base64 data URL (logo / favicon). The browser already shrinks it;
 * this is the server-side safety net. Returns null for "remove the image".
 */
export function parseImageDataUrl(v: unknown, label: string, maxChars: number): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^data:image\/(png|jpeg|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/.test(v)) {
    throw new HttpError(400, `${label} must be a PNG, JPEG or ICO image`);
  }
  if (v.length > maxChars) throw new HttpError(400, `${label} image is too large`);
  return v;
}

export const MAX_LOGO_CHARS = 450_000; // ~330 KB; the browser shrinks logos well below this
export const MAX_FAVICON_CHARS = 120_000;
export const MAX_ICON_CHARS = 800_000; // the 512x512 app icon (PNG)
export const MAX_UPI_QR_CHARS = 410_000; // a 300 KB image is ~400,000 base64 characters
