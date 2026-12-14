/**
 * Selection ops -> pixels, in plain TypeScript (no canvas), so the result is exact and testable.
 * A pixel is selected when its centre (x + 0.5, y + 0.5) lies inside the shape.
 * The mask is one byte per pixel: 255 = selected, 0 = not. The server thresholds at 128.
 */

export type Mode = "add" | "sub";
export type Box = { x0: number; y0: number; x1: number; y1: number }; // x1, y1 exclusive
export type ShapeOp = Box & { kind: "rect" | "ellipse"; mode: Mode };
export type FreeOp = { kind: "free"; mode: Mode; size: number; pts: [number, number][] };
export type Op = ShapeOp | FreeOp;

export const clampBox = (b: Box, W: number, H: number): Box => ({
  x0: Math.max(0, Math.min(W, b.x0)),
  y0: Math.max(0, Math.min(H, b.y0)),
  x1: Math.max(0, Math.min(W, b.x1)),
  y1: Math.max(0, Math.min(H, b.y1)),
});

export function opBounds(op: Op): Box {
  if (op.kind !== "free") return { x0: op.x0, y0: op.y0, x1: op.x1, y1: op.y1 };
  const r = op.size / 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of op.pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0: Math.floor(x0 - r), y0: Math.floor(y0 - r), x1: Math.ceil(x1 + r) + 1, y1: Math.ceil(y1 + r) + 1 };
}

/** Draw `op` into `mask`, touching only pixels inside `clip` (image bounds by default). */
export function rasterize(mask: Uint8Array, W: number, H: number, op: Op, clip?: Box): void {
  const v = op.mode === "add" ? 255 : 0;
  const c = clampBox(clip ?? { x0: 0, y0: 0, x1: W, y1: H }, W, H);
  const b = clampBox(opBounds(op), W, H);
  const X0 = Math.max(b.x0, c.x0), X1 = Math.min(b.x1, c.x1), Y0 = Math.max(b.y0, c.y0), Y1 = Math.min(b.y1, c.y1);
  if (X0 >= X1 || Y0 >= Y1) return;

  if (op.kind === "rect") {
    for (let y = Y0; y < Y1; y++) mask.fill(v, y * W + X0, y * W + X1);
    return;
  }
  if (op.kind === "ellipse") {
    const rx = (op.x1 - op.x0) / 2, ry = (op.y1 - op.y0) / 2, cx = op.x0 + rx, cy = op.y0 + ry;
    if (rx <= 0 || ry <= 0) return;
    for (let y = Y0; y < Y1; y++) {
      const dy = (y + 0.5 - cy) / ry;
      if (dy * dy > 1) continue;
      const half = rx * Math.sqrt(1 - dy * dy);
      // centres with |x + 0.5 - cx| <= half
      const a = Math.max(X0, Math.ceil(cx - half - 0.5)), e = Math.min(X1, Math.floor(cx + half - 0.5) + 1);
      if (a < e) mask.fill(v, y * W + a, y * W + e);
    }
    return;
  }
  const free = op as FreeOp;
  const r = free.size / 2, r2 = r * r, p = free.pts;
  const segs: [number, number][][] = p.length === 1 ? [[p[0], p[0]]] : p.slice(1).map((q, i) => [p[i], q]);
  for (const [[ax, ay], [bx, by]] of segs) {
    const sx0 = Math.max(X0, Math.floor(Math.min(ax, bx) - r)), sx1 = Math.min(X1, Math.ceil(Math.max(ax, bx) + r) + 1);
    const sy0 = Math.max(Y0, Math.floor(Math.min(ay, by) - r)), sy1 = Math.min(Y1, Math.ceil(Math.max(ay, by) + r) + 1);
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    for (let y = sy0; y < sy1; y++) {
      const py = y + 0.5;
      for (let x = sx0; x < sx1; x++) {
        const px = x + 0.5;
        const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
        const qx = ax + t * dx - px, qy = ay + t * dy - py;
        if (qx * qx + qy * qy <= r2) mask[y * W + x] = v;
      }
    }
  }
}

/** FNV-1a hash, for exactness checks (undo/redo, overlay == export). */
export function hashMask(mask: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < mask.length; i++) h = Math.imul(h ^ mask[i], 0x01000193);
  return (h >>> 0).toString(16);
}
