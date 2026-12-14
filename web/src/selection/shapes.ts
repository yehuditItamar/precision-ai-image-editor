/** Shape gestures in image pixels. All maths is on integers first, so Shift really gives W = H. */
import type { Box } from "./raster";

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const normalize = (b: Box): Box => ({
  x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1),
});

export function fromDrag(start: [number, number], p: [number, number], square: boolean, fromCentre: boolean): Box {
  const sx = Math.round(start[0]), sy = Math.round(start[1]);
  let dx = Math.round(p[0]) - sx, dy = Math.round(p[1]) - sy;
  if (square) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * m; dy = (dy < 0 ? -1 : 1) * m;
  }
  if (fromCentre) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    return { x0: sx - ax, y0: sy - ay, x1: sx + ax, y1: sy + ay };
  }
  return normalize({ x0: sx, y0: sy, x1: sx + dx, y1: sy + dy });
}

export function resize(orig: Box, h: Handle, p: [number, number], square: boolean): Box {
  let { x0, y0, x1, y1 } = orig;
  const px = Math.round(p[0]), py = Math.round(p[1]);
  if (h.includes("w")) x0 = px;
  if (h.includes("e")) x1 = px;
  if (h.includes("n")) y0 = py;
  if (h.includes("s")) y1 = py;
  if (square && h.length === 2) {
    const m = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    if (h.includes("w")) x0 = x1 - m; else x1 = x0 + m;
    if (h.includes("n")) y0 = y1 - m; else y1 = y0 + m;
  }
  return normalize({ x0, y0, x1, y1 });
}

/** Moves keep the size and stay inside the image. */
export function moveTo(b: Box, x0: number, y0: number, W: number, H: number): Box {
  const w = b.x1 - b.x0, h = b.y1 - b.y0;
  const nx = Math.min(Math.max(0, Math.round(x0)), Math.max(0, W - w));
  const ny = Math.min(Math.max(0, Math.round(y0)), Math.max(0, H - h));
  return { x0: nx, y0: ny, x1: nx + w, y1: ny + h };
}

/** Exact numbers typed by the user, kept inside the image and at least 1 px. */
export function fromNumbers(x: number, y: number, w: number, h: number, W: number, H: number): Box {
  const x0 = Math.min(Math.max(0, Math.round(x)), W - 1), y0 = Math.min(Math.max(0, Math.round(y)), H - 1);
  return { x0, y0, x1: Math.min(W, x0 + Math.max(1, Math.round(w))), y1: Math.min(H, y0 + Math.max(1, Math.round(h))) };
}
