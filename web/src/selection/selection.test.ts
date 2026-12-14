import { describe, expect, it } from "vitest";
import { Selection } from "./document";
import { type Op, hashMask, rasterize } from "./raster";
import { fromDrag, fromNumbers, moveTo, resize } from "./shapes";

const count = (m: Uint8Array) => m.reduce((n, v) => n + (v ? 1 : 0), 0);
const at = (s: Selection, x: number, y: number) => s.mask[y * s.W + x];

describe("rasterising", () => {
  it("a rectangle selects exactly its pixels", () => {
    const s = new Selection(200, 100);
    s.startShape("rect", "add", { x0: 10, y0: 20, x1: 50, y1: 70 });
    expect(count(s.mask)).toBe(40 * 50);
    expect([at(s, 10, 20), at(s, 49, 69), at(s, 9, 20), at(s, 50, 20), at(s, 10, 19), at(s, 10, 70)]).toEqual([255, 255, 0, 0, 0, 0]);
  });

  it("an ellipse matches its area and is symmetric", () => {
    const W = 600, H = 400, m = new Uint8Array(W * H);
    rasterize(m, W, H, { kind: "ellipse", mode: "add", x0: 100, y0: 50, x1: 500, y1: 350 });
    expect(Math.abs(count(m) / (Math.PI * 200 * 150) - 1)).toBeLessThan(0.005);
    for (const [x, y] of [[120, 200], [300, 60], [150, 100]]) {
      expect(m[y * W + x]).toBe(m[y * W + (599 - x)]);
      expect(m[y * W + x]).toBe(m[(399 - y) * W + x]);
    }
  });

  it("rectangle minus circle gives the exact difference", () => {
    const s = new Selection(400, 400);
    s.startShape("rect", "add", { x0: 50, y0: 50, x1: 350, y1: 350 });
    s.startShape("ellipse", "sub", { x0: 100, y0: 100, x1: 300, y1: 300 });
    const circle = new Uint8Array(400 * 400);
    rasterize(circle, 400, 400, { kind: "ellipse", mode: "add", x0: 100, y0: 100, x1: 300, y1: 300 });
    expect(count(s.mask)).toBe(300 * 300 - count(circle));
  });

  it("a freehand subtract stroke clears exactly what the add stroke painted", () => {
    const s = new Selection(300, 200);
    const stroke = (mode: "add" | "sub") => {
      s.startFree(mode, 9, [20.3, 40.7]);
      for (const p of [[80, 90], [150.5, 60.2], [280, 150]] as [number, number][]) s.extendFree(p);
    };
    stroke("add");
    expect(count(s.mask)).toBeGreaterThan(0);
    stroke("sub");
    expect(count(s.mask)).toBe(0);
  });

  it("a 3 px freehand line on a 24 MP photo is fast and thin", () => {
    const s = new Selection(6000, 4000);
    const t0 = performance.now();
    s.startFree("add", 3, [100, 100]);
    for (let i = 1; i <= 200; i++) s.extendFree([100 + i * 25, 100 + i * 5]);
    expect(performance.now() - t0).toBeLessThan(2000);
    const n = count(s.mask);
    const len = Math.hypot(5000, 1000);
    expect(n).toBeGreaterThan(len * 2.5);
    expect(n).toBeLessThan(len * 3.5 + 20);
  });

  it("pixels outside the image are ignored", () => {
    const s = new Selection(50, 50);
    s.startShape("rect", "add", { x0: -20, y0: 40, x1: 80, y1: 90 });
    expect(count(s.mask)).toBe(50 * 10);
  });
});

describe("gestures", () => {
  it("Shift gives equal sides when drawing and resizing (regression: 190 x 189)", () => {
    for (const p of [[190.4, 189.6], [10.5, 300.2], [-50.5, -20.4]] as [number, number][]) {
      const b = fromDrag([100.4, 100.6], p, true, false);
      expect(b.x1 - b.x0).toBe(b.y1 - b.y0);
      const r = resize({ x0: 10, y0: 10, x1: 100, y1: 60 }, "se", p, true);
      expect(r.x1 - r.x0).toBe(r.y1 - r.y0);
    }
  });

  it("Alt draws from the centre", () => {
    expect(fromDrag([100, 100], [130, 90], false, true)).toEqual({ x0: 70, y0: 90, x1: 130, y1: 110 });
  });

  it("moves keep the size and stay inside the image", () => {
    expect(moveTo({ x0: 10, y0: 10, x1: 60, y1: 30 }, 990, -5, 1000, 500)).toEqual({ x0: 950, y0: 0, x1: 1000, y1: 20 });
  });

  it("typed numbers select exactly those pixels", () => {
    const s = new Selection(2400, 1600);
    s.startShape("rect", "add", fromNumbers(1000, 500, 140, 800, 2400, 1600));
    expect(count(s.mask)).toBe(140 * 800);
    expect([at(s, 1000, 500), at(s, 1139, 1299), at(s, 1140, 500), at(s, 999, 500)]).toEqual([255, 255, 0, 0]);
  });
});

describe("editing", () => {
  it("moving the active shape leaves nothing behind", () => {
    const s = new Selection(300, 300);
    s.startShape("rect", "add", { x0: 10, y0: 10, x1: 60, y1: 60 });
    for (let i = 1; i <= 20; i++) s.updateShape(moveTo(s.activeShape!, 10 + i * 7, 10 + i * 3, 300, 300));
    const ref = new Selection(300, 300);
    ref.startShape("rect", "add", { x0: 150, y0: 70, x1: 200, y1: 120 });
    expect(hashMask(s.mask)).toBe(hashMask(ref.mask));
  });

  it("Esc removes only the active shape", () => {
    const s = new Selection(200, 200);
    s.startShape("rect", "add", { x0: 0, y0: 0, x1: 50, y1: 50 });
    const h = hashMask(s.mask);
    s.startShape("ellipse", "add", { x0: 100, y0: 100, x1: 150, y1: 150 });
    s.cancelShape();
    expect(hashMask(s.mask)).toBe(h);
    expect(s.ops).toHaveLength(1);
  });

  it("undo and redo restore identical selections across mixed tools", () => {
    const s = new Selection(400, 300);
    const hashes = [hashMask(s.mask)];
    s.startShape("rect", "add", { x0: 20, y0: 20, x1: 300, y1: 200 }); hashes.push(hashMask(s.mask));
    s.startShape("ellipse", "sub", { x0: 60, y0: 40, x1: 200, y1: 180 }); hashes.push(hashMask(s.mask));
    s.startFree("add", 12, [10, 290]); s.extendFree([390, 250]); hashes.push(hashMask(s.mask));
    for (let i = 3; i > 0; i--) { s.undo(); expect(hashMask(s.mask)).toBe(hashes[i - 1]); }
    for (let i = 1; i <= 3; i++) { s.redo(); expect(hashMask(s.mask)).toBe(hashes[i]); }
    s.clear();
    expect(s.isEmpty()).toBe(true);
  });

  it("dirty-region updates equal a full redraw", () => {
    const s = new Selection(500, 400);
    s.startShape("ellipse", "add", { x0: 30, y0: 30, x1: 300, y1: 260 });
    s.updateShape({ x1: 420, y1: 380 });
    s.startShape("rect", "sub", { x0: 100, y0: 100, x1: 200, y1: 150 });
    s.updateShape(moveTo(s.activeShape!, 250, 200, 500, 400));
    s.startFree("add", 20, [5, 5]); s.extendFree([495, 395]);
    const full = new Uint8Array(500 * 400);
    s.ops.forEach((op: Op) => rasterize(full, 500, 400, op));
    expect(hashMask(s.mask)).toBe(hashMask(full));
  });

  it("restores the same selection on an edited photo", () => {
    const s = new Selection(300, 200);
    s.startShape("ellipse", "add", { x0: 10, y0: 10, x1: 200, y1: 150 });
    s.startFree("sub", 8, [0, 0]); s.extendFree([300, 200]);
    s.commit();
    expect(hashMask(Selection.restore(300, 200, s.ops).mask)).toBe(hashMask(s.mask));
  });
});
