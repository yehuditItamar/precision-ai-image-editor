/**
 * The selection as an ordered list of ops plus one "active" shape that can still be edited.
 * `base` holds every committed op; `mask` = base + active. Only the changed region is recomputed,
 * which keeps dragging fast on large photos. `mask` is exactly what is shown and what is sent.
 */
import { type Box, type FreeOp, type Op, type ShapeOp, clampBox, opBounds, rasterize } from "./raster";

const union = (a: Box | null, b: Box | null): Box | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };

export class Selection {
  readonly mask: Uint8Array;
  private base: Uint8Array;
  ops: Op[] = [];
  private redoStack: Op[] = [];
  active: number | null = null;

  constructor(readonly W: number, readonly H: number, public onChange: (dirty: Box) => void = () => {}) {
    this.mask = new Uint8Array(W * H);
    this.base = new Uint8Array(W * H);
  }

  get canUndo() { return this.ops.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get activeShape(): ShapeOp | null {
    const op = this.active === null ? null : this.ops[this.active];
    return op && op.kind !== "free" ? op : null;
  }
  isEmpty(): boolean {
    for (let i = 0; i < this.mask.length; i++) if (this.mask[i]) return false;
    return true;
  }

  /** Recompute `mask` inside `region` from base and the active shape. */
  private refresh(region: Box | null) {
    if (!region) return;
    const r = clampBox(region, this.W, this.H);
    if (r.x0 >= r.x1 || r.y0 >= r.y1) return;
    for (let y = r.y0; y < r.y1; y++) {
      const i = y * this.W;
      this.mask.set(this.base.subarray(i + r.x0, i + r.x1), i + r.x0);
    }
    const a = this.active === null ? null : this.ops[this.active];
    if (a) rasterize(this.mask, this.W, this.H, a, r);
    this.onChange(r);
  }

  private rebuild() {
    this.base.fill(0);
    this.ops.forEach((op, i) => { if (i !== this.active) rasterize(this.base, this.W, this.H, op); });
    this.refresh({ x0: 0, y0: 0, x1: this.W, y1: this.H });
  }

  /** Bake the active shape into base: it can no longer be edited, only undone. */
  commit() {
    if (this.active === null) return;
    const op = this.ops[this.active];
    this.active = null;
    rasterize(this.base, this.W, this.H, op);
    this.refresh(opBounds(op));
  }

  startShape(kind: "rect" | "ellipse", mode: ShapeOp["mode"], box: Box) {
    this.commit();
    this.ops.push({ kind, mode, ...box });
    this.redoStack = [];
    this.active = this.ops.length - 1;
    this.refresh(box);
  }

  updateShape(patch: Partial<ShapeOp>) {
    const s = this.activeShape;
    if (!s) return;
    const before = opBounds(s);
    const next = { ...s, ...patch };
    const c = clampBox(next, this.W, this.H);
    this.ops[this.active!] = { ...next, ...c };
    this.refresh(union(before, opBounds(this.ops[this.active!])));
  }

  /** Removes the active shape (Esc, or a click that drew nothing). */
  cancelShape() {
    const s = this.activeShape;
    if (!s) return;
    this.ops.splice(this.active!, 1);
    this.active = null;
    this.refresh(opBounds(s));
  }

  startFree(mode: FreeOp["mode"], size: number, p: [number, number]) {
    this.commit();
    const op: FreeOp = { kind: "free", mode, size, pts: [p] };
    this.ops.push(op);
    this.redoStack = [];
    rasterize(this.base, this.W, this.H, op);
    this.refresh(opBounds(op));
  }

  extendFree(p: [number, number]) {
    const op = this.ops[this.ops.length - 1];
    if (!op || op.kind !== "free") return;
    const last = op.pts[op.pts.length - 1];
    op.pts.push(p);
    const seg: FreeOp = { ...op, pts: [last, p] };
    rasterize(this.base, this.W, this.H, seg);
    this.refresh(opBounds(seg));
  }

  /** Removes the last op without keeping it for redo (a stroke abandoned by a two-finger gesture). */
  dropLast() {
    if (!this.ops.length) return;
    this.ops.pop();
    this.active = null;
    this.rebuild();
  }

  undo() {
    if (!this.ops.length) return;
    this.redoStack.push(this.ops.pop()!);
    this.active = null;
    this.rebuild();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.commit();
    this.ops.push(this.redoStack.pop()!);
    this.rebuild();
  }

  clear() {
    if (!this.ops.length) return;
    this.ops = [];
    this.redoStack = [];
    this.active = null;
    this.rebuild();
  }

  /** Same shapes on a photo of the same size (after an accepted edit). */
  static restore(W: number, H: number, ops: Op[], onChange?: (d: Box) => void): Selection {
    const s = new Selection(W, H, onChange);
    s.ops = ops.map((o) => (o.kind === "free" ? { ...o, pts: o.pts.map((p) => [p[0], p[1]] as [number, number]) } : { ...o }));
    s.rebuild();
    return s;
  }
}
