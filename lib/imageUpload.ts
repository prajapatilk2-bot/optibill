// Browser-side: turn a picked image file into a small base64 PNG/JPEG data URL for the database.

const OK_TYPES = /^image\/(png|jpe?g|webp|gif|x-icon|vnd\.microsoft\.icon)$/;

/**
 * Shrinks the picked image to fit `maxSide` pixels and returns a data URL.
 * Logos: PNG (or a JPEG when the PNG would be big). Favicons: always a small PNG. .ico files are read by the browser too.
 */
export async function fileToImageDataUrl(file: File, o: { maxSide: number; maxChars: number; square?: boolean }): Promise<string> {
  if (!OK_TYPES.test(file.type) && !/\.ico$/i.test(file.name)) throw new Error("Please choose a PNG, JPEG or ICO image");
  const src = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That image could not be read. Try a PNG or JPEG."));
      i.src = src;
    });
    const scale = Math.min(1, o.maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    if (o.square) {
      // an app icon is a square on a white background: the picture keeps its shape and is centred (never stretched or cropped)
      const side = Math.max(w, h);
      canvas.width = side;
      canvas.height = side;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, side, side);
      ctx.drawImage(img, Math.round((side - w) / 2), Math.round((side - h) / 2), w, h);
    } else {
      canvas.width = w;
      canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);
    }
    const W = canvas.width;
    const H = canvas.height;
    let out = canvas.toDataURL("image/png");
    if (out.length > o.maxChars) {
      ctx.globalCompositeOperation = "destination-over"; // white background for JPEG
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, W, H);
      out = canvas.toDataURL("image/jpeg", 0.85);
    }
    if (out.length > o.maxChars) throw new Error("That image is too large. Please choose a smaller one.");
    return out;
  } finally {
    URL.revokeObjectURL(src);
  }
}

export const LOGO_IMAGE = { maxSide: 400, maxChars: 300_000 };
export const FAVICON_IMAGE = { maxSide: 64, maxChars: 60_000 };
export const ICON_IMAGE = { maxSide: 512, maxChars: 700_000, square: true };
