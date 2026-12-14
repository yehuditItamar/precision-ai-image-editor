/** Loading photos and turning the selection into the PNG the server expects. */

export const MAX_BYTES = 25 * 1024 * 1024;
export const MAX_PIXELS = 40_000_000;

export type Picture = { blob: Blob; bitmap: ImageBitmap; W: number; H: number };

export async function loadPicture(blob: Blob): Promise<Picture> {
  // Applies EXIF orientation exactly as the server does, so both see the same pixels.
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  return { blob, bitmap, W: bitmap.width, H: bitmap.height };
}

export type OpenProblem = "wrongType" | "tooLarge" | "damaged";

export function checkFile(f: File): OpenProblem | null {
  if (!["image/jpeg", "image/png"].includes(f.type)) return "wrongType";
  if (f.size > MAX_BYTES) return "tooLarge";
  return null;
}

/** A small cover-cropped preview for the versions list (54×36 at 2x). */
export async function thumbnail(bitmap: ImageBitmap): Promise<string> {
  const c = document.createElement("canvas");
  c.width = 108; c.height = 72;
  const s = Math.max(c.width / bitmap.width, c.height / bitmap.height), w = bitmap.width * s, h = bitmap.height * s;
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, (c.width - w) / 2, (c.height - h) / 2, w, h);
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.85));
  return blob ? URL.createObjectURL(blob) : "";
}

/** White = selected, black = not, at the photo's own size. */
export function maskToPng(mask: Uint8Array, W: number, H: number): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const STRIP = 512; // rows at a time: never a full-size RGBA copy in memory at once
  for (let y0 = 0; y0 < H; y0 += STRIP) {
    const h = Math.min(STRIP, H - y0), d = ctx.createImageData(W, h), px = d.data;
    for (let i = 0, j = y0 * W; i < W * h; i++, j++) {
      const v = mask[j] ? 255 : 0;
      px[4 * i] = px[4 * i + 1] = px[4 * i + 2] = v;
      px[4 * i + 3] = 255;
    }
    ctx.putImageData(d, 0, y0);
  }
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("PNG encoding failed"))), "image/png"));
}

export function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
