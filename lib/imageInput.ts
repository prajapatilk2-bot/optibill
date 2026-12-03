import { HttpError } from "@/lib/http";

// Uploaded images arrive as base64 data URLs (shop logo, favicon, app icon, UPI QR images, support screenshots). Before one is stored:
//  - the type is decided by the file's own first bytes, not by what the upload says it is (PNG, JPEG or WebP only)
//  - the size is capped (5 MB decoded; each caller may be stricter)
//  - the picture's metadata is removed (EXIF with GPS position and camera details, comments, XMP, thumbnails…)
//  - anything that is not a well-formed picture of that type is refused
// Stored images are only ever shown as <img> data URLs / served with their own image type: they are never executed.

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIME = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" } as const;
type Kind = keyof typeof MIME;

function sniff(b: Buffer): Kind | null {
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

/** JPEG: drops the EXIF / XMP (APP1), IPTC (APP13) and comment segments; keeps everything needed to draw the picture. */
function stripJpeg(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error("bad jpeg");
    const marker = b[i + 1];
    if (marker === 0xd9) {
      out.push(b.subarray(i, i + 2));
      return Buffer.concat(out);
    }
    if (marker === 0xda) {
      out.push(b.subarray(i)); // the scan data runs to the end of the file
      return Buffer.concat(out);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      out.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) throw new Error("bad jpeg");
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe || (marker >= 0xe3 && marker <= 0xec);
    if (!drop) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  throw new Error("bad jpeg");
}

/** PNG: keeps only the chunks that draw the picture; text, EXIF and time chunks are dropped. */
function stripPng(b: Buffer): Buffer {
  const keep = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "pHYs", "sBIT", "bKGD", "acTL", "fcTL", "fdAT"]);
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  let sawEnd = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString("ascii", i + 4, i + 8);
    const end = i + 12 + len;
    if (end > b.length) throw new Error("bad png");
    if (keep.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") {
      sawEnd = true;
      break;
    }
  }
  if (!sawEnd) throw new Error("bad png");
  return Buffer.concat(out);
}

/** WebP: drops the EXIF and XMP chunks (and clears their flags). */
function stripWebp(b: Buffer): Buffer {
  const chunks: Buffer[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const type = b.toString("ascii", i, i + 4);
    const len = b.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > b.length) throw new Error("bad webp");
    if (type !== "EXIF" && type !== "XMP ") {
      const chunk = Buffer.from(b.subarray(i, Math.min(end, b.length)));
      if (type === "VP8X" && chunk.length >= 9) chunk[8] &= ~(0x08 | 0x04); // no EXIF / XMP any more
      chunks.push(chunk);
    }
    i = end;
  }
  const body = Buffer.concat([Buffer.from("WEBP"), ...chunks]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "ascii");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/**
 * Checks and cleans an uploaded image sent as a base64 data URL. Returns the cleaned data URL, or null for "remove the image".
 * `maxChars` is the caller's own limit on the finished data URL.
 */
export function parseImageDataUrl(v: unknown, label: string, maxChars: number): string | null {
  if (v === null || v === undefined || v === "") return null;
  const m = typeof v === "string" ? /^data:(image\/[a-z.+-]+);base64,([A-Za-z0-9+/]+=*)$/.exec(v) : null;
  if (!m) throw new HttpError(400, `${label} must be a JPEG, PNG or WebP image`);
  if (m[2].length > Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 8) throw new HttpError(400, `${label} is larger than 5 MB`);
  const raw = Buffer.from(m[2], "base64");
  if (raw.length > MAX_IMAGE_BYTES) throw new HttpError(400, `${label} is larger than 5 MB`);
  const kind = sniff(raw);
  if (!kind) throw new HttpError(400, `${label} must be a JPEG, PNG or WebP image`);
  if (m[1] !== MIME[kind]) throw new HttpError(400, `${label}: the file is not really a ${m[1].replace("image/", "").toUpperCase()} image`);
  let clean: Buffer;
  try {
    clean = kind === "jpeg" ? stripJpeg(raw) : kind === "png" ? stripPng(raw) : stripWebp(raw);
  } catch {
    throw new HttpError(400, `${label} is not a valid ${kind.toUpperCase()} image`);
  }
  const out = `data:${MIME[kind]};base64,${clean.toString("base64")}`;
  if (out.length > maxChars) throw new HttpError(400, `${label} image is too large`);
  return out;
}

export const MAX_LOGO_CHARS = 450_000; // ~330 KB; the browser shrinks logos well below this
export const MAX_FAVICON_CHARS = 120_000;
export const MAX_ICON_CHARS = 2_800_000; // the app icon: at most 2 MB (it is served on every page load; the browser shrinks it to 512x512 first)
export const MAX_UPI_QR_CHARS = 410_000; // a 300 KB image is ~400,000 base64 characters
export const MAX_SCREENSHOT_CHARS = 3_000_000;
