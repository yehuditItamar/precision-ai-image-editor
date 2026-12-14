/**
 * The photo with zoom and pan, the selection highlight, shape handles, and before/after comparing.
 *
 * The highlight follows design/specs/components.md: everything outside the selection is dimmed and
 * the selected pixels show untouched, with a white + dashed outline around them. It is sampled per
 * screen pixel from Selection.mask, the same bytes that are sent to the server, so what is shown is
 * exactly what will change. The outline is traced from that same sampled mask.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Box, Mode } from "../selection/raster";
import { Selection } from "../selection/document";
import { type Handle, fromDrag, moveTo, resize } from "../selection/shapes";
import { Arrows } from "./Icons";

export type Tool = "rect" | "ellipse" | "free";
export type Compare = "before" | "after" | "slider";
export type ViewportHandle = { fit(): void; zoomBy(f: number): void };
export type PhotoLabel = { text: string; tone: "dark" | "accent" | "violet" };

type Props = {
  picture: ImageBitmap;
  after: ImageBitmap | null; // set while showing a result
  compare: Compare;
  holdBefore: boolean;
  selection: Selection;
  showSelection: boolean;
  contrast: boolean;
  tool: Tool;
  mode: Mode;
  brush: number;
  locked: boolean; // while the AI works: look, zoom and pan only
  working: boolean; // the sheen through the selected area
  rtl: boolean;
  label: PhotoLabel | null; // e.g. "Version 1" when not comparing
  text: { before: string; after: string; slider: string; photo: string };
  onChanged(): void;
  onZoom(z: number): void;
  onHold(on: boolean): void;
};

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CORNERS: Handle[] = ["nw", "ne", "se", "sw"];
const CURSORS: Record<string, string> = { n: "ns", s: "ns", e: "ew", w: "ew", nw: "nwse", se: "nwse", ne: "nesw", sw: "nesw" };
const coarse = () => matchMedia("(pointer: coarse)").matches;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(p, ref) {
  const wrap = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const imgC = useRef<HTMLCanvasElement>(null), afterC = useRef<HTMLCanvasElement>(null);
  const hlC = useRef<HTMLCanvasElement>(null), ui = useRef<HTMLCanvasElement>(null), brushRing = useRef<HTMLDivElement>(null);
  const splitLine = useRef<HTMLDivElement>(null), splitKnob = useRef<HTMLDivElement>(null);
  const labelStart = useRef<HTMLSpanElement>(null), labelEnd = useRef<HTMLSpanElement>(null);
  const view = useRef({ zoom: 1, panX: 0, panY: 0, split: 0.5 });
  // Screen-space selection sample: 0 = not photo, 1 = photo, 2 = selected. Rebuilt when the view or selection changes.
  const hl = useRef<{ sm: Uint8Array; w: number; h: number; dirty: boolean; outline: Path2D | null; t0: number; raf: number }>(
    { sm: new Uint8Array(0), w: 0, h: 0, dirty: true, outline: null, t0: performance.now(), raf: 0 });
  const props = useRef(p);
  props.current = p;
  const { W, H } = p.selection;

  // ---- view transform
  function apply() {
    const v = view.current, P = props.current;
    Object.assign(frame.current!.style, { left: `${v.panX}px`, top: `${v.panY}px`, width: `${W * v.zoom}px`, height: `${H * v.zoom}px` });
    stage.current!.style.transform = `scale(${v.zoom})`;
    const a = afterC.current!;
    const showAfter = !!P.after && !P.holdBefore && P.compare !== "before";
    a.style.visibility = showAfter ? "visible" : "hidden";
    a.style.clipPath = P.after && P.compare === "slider" && !P.holdBefore
      ? (P.rtl ? `inset(0 ${(1 - v.split) * 100}% 0 0)` : `inset(0 0 0 ${v.split * 100}%)`) : "none";
    placeOverlays();
    hl.current.dirty = true;
    drawAll();
    P.onZoom(v.zoom);
  }
  const fit = () => {
    const r = wrap.current!.getBoundingClientRect(), v = view.current;
    if (!r.width || !r.height) return;
    v.zoom = Math.min(r.width / W, r.height / H) * 0.9;
    v.panX = (r.width - W * v.zoom) / 2;
    v.panY = (r.height - H * v.zoom) / 2;
    apply();
  };
  const zoomAt = (f: number, mx: number, my: number) => {
    const v = view.current, nz = Math.min(32, Math.max(0.01, v.zoom * f));
    v.panX = mx - ((mx - v.panX) * nz) / v.zoom;
    v.panY = my - ((my - v.panY) * nz) / v.zoom;
    v.zoom = nz;
    apply();
  };
  useImperativeHandle(ref, () => ({
    fit,
    zoomBy: (f) => { const r = wrap.current!.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); },
  }));

  // Labels, split line and knob are HTML so they stay sharp and accessible.
  function placeOverlays() {
    const P = props.current, v = view.current, r = wrap.current!.getBoundingClientRect();
    const fx0 = Math.max(v.panX, 0), fx1 = Math.min(v.panX + W * v.zoom, r.width), fy0 = Math.max(v.panY, 0);
    const slider = !!P.after && P.compare === "slider" && !P.holdBefore;
    // Labels sit inside the visible part of the photo, at its top start / top end.
    const ls = labelStart.current!, le = labelEnd.current!;
    ls.style.top = le.style.top = `${fy0 + 12}px`;
    ls.style.left = `${fx0 + 12}px`;
    le.style.left = "";
    le.style.right = `${r.width - fx1 + 12}px`;
    const line = splitLine.current!, knob = splitKnob.current!;
    line.style.display = slider ? "block" : "none";
    knob.style.display = slider ? "flex" : "none"; // flex keeps the arrows centred in the circle
    if (slider) {
      const sx = v.panX + v.split * W * v.zoom;
      const top = Math.max(v.panY, 0), bot = Math.min(v.panY + H * v.zoom, r.height);
      Object.assign(line.style, { left: `${sx - 1}px`, top: `${top}px`, height: `${Math.max(0, bot - top)}px` });
      Object.assign(knob.style, { left: `${sx - 23}px`, top: `${(top + bot) / 2 - 23}px` });
      const pct = Math.round((P.rtl ? 1 - v.split : v.split) * 100);
      knob.setAttribute("aria-valuenow", String(pct));
      knob.setAttribute("aria-valuetext", `${pct}%`);
    }
    // Label texts: which side shows what.
    const { before, after } = P.text;
    let start: PhotoLabel | null = null, end: PhotoLabel | null = null;
    if (P.after) {
      if (P.holdBefore || P.compare === "before") start = { text: before, tone: "dark" };
      else if (P.compare === "after") start = { text: after, tone: "accent" };
      else { start = { text: before, tone: "dark" }; end = { text: after, tone: "accent" }; }
    } else start = P.label;
    // In right-to-left the start side is the right one: put the start label in the right-hand element.
    const [leftL, rightL] = P.rtl ? [end, start] : [start, end];
    for (const [el, l] of [[ls, leftL], [le, rightL]] as const) {
      el.style.display = l ? "block" : "none";
      if (l) { el.textContent = l.text; el.dataset.tone = l.tone; }
    }
  }

  // ---- canvases with the photo and the result
  useEffect(() => {
    const c = imgC.current!;
    c.width = W; c.height = H;
    c.getContext("2d")!.drawImage(p.picture, 0, 0);
    fit();
  }, [p.picture]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = afterC.current!;
    if (!p.after) { c.width = c.height = 0; apply(); return; }
    c.width = W; c.height = H;
    c.getContext("2d")!.drawImage(p.after, 0, 0);
    view.current.split = 0.5;
    apply();
  }, [p.after]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { apply(); }, [p.compare, p.holdBefore, p.rtl, p.label, p.text.before]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { hl.current.dirty = true; drawAll(); }, [p.showSelection, p.contrast, p.tool, p.locked]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let raf = 0;
    p.selection.onChange = () => {
      hl.current.dirty = true;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawAll(); props.current.onChanged(); });
    };
    hl.current.dirty = true;
    drawAll();
    return () => cancelAnimationFrame(raf);
  }, [p.selection]); // eslint-disable-line react-hooks/exhaustive-deps

  // The sheen loop runs only while the AI works.
  useEffect(() => {
    const h = hl.current;
    if (!p.working || reducedMotion()) { drawAll(); return; }
    h.t0 = performance.now();
    const loop = () => { drawHighlight(); h.raf = requestAnimationFrame(loop); };
    h.raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(h.raf); drawAll(); };
  }, [p.working]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the highlight
  function sample() {
    const h = hl.current, P = props.current, v = view.current, c = hlC.current!, r = wrap.current!.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), hh = Math.max(1, Math.round(r.height));
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    if (h.sm.length !== w * hh) h.sm = new Uint8Array(w * hh); else h.sm.fill(0);
    h.w = w; h.h = hh;
    const sm = h.sm, m = P.selection.mask;
    const x0 = Math.max(0, Math.floor(v.panX)), x1 = Math.min(w, Math.ceil(v.panX + W * v.zoom));
    const y0 = Math.max(0, Math.floor(v.panY)), y1 = Math.min(hh, Math.ceil(v.panY + H * v.zoom));
    const cols = new Int32Array(Math.max(0, x1 - x0));
    for (let x = x0; x < x1; x++) cols[x - x0] = Math.min(W - 1, Math.max(0, Math.floor((x + 0.5 - v.panX) / v.zoom)));
    for (let y = y0; y < y1; y++) {
      const iy = Math.floor((y + 0.5 - v.panY) / v.zoom);
      if (iy < 0 || iy >= H) continue;
      const row = iy * W, o = y * w;
      for (let x = x0; x < x1; x++) {
        const px = (x + 0.5 - v.panX) / v.zoom;
        if (px < 0 || px >= W) continue;
        sm[o + x] = m[row + cols[x - x0]] ? 2 : 1;
      }
    }
    h.outline = trace(sm, w, hh);
    h.dirty = false;
  }

  function drawHighlight() {
    const h = hl.current, P = props.current, c = hlC.current!;
    if (h.dirty) sample();
    const g = c.getContext("2d")!;
    const show = P.showSelection && P.selection.ops.length > 0 && !P.after;
    if (!show) { g.clearRect(0, 0, c.width, c.height); return; }
    const img = g.createImageData(h.w, h.h), d = img.data, sm = h.sm;
    const dimA = Math.round((P.contrast ? 0.78 : 0.5) * 255), [dr, dg, db] = P.contrast ? [0, 0, 0] : [20, 16, 12];
    // Sheen: a soft white band moving down through the selected area every 2.6 s.
    let band = -1e9, bandH = 70;
    if (P.working && !reducedMotion()) {
      const t = ((performance.now() - h.t0) % 2600) / 2600, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      band = -bandH * 2 + e * (h.h + bandH * 4);
    }
    for (let y = 0, i = 0; y < h.h; y++) {
      const sheen = Math.abs(y - band) < bandH ? 0.32 * (1 - Math.abs(y - band) / bandH) : 0;
      for (let x = 0; x < h.w; x++, i++) {
        const s = sm[i], j = i * 4;
        if (s === 1) { d[j] = dr; d[j + 1] = dg; d[j + 2] = db; d[j + 3] = dimA; }
        else if (s === 2 && sheen) { d[j] = d[j + 1] = d[j + 2] = 255; d[j + 3] = Math.round(sheen * 255); }
      }
    }
    g.putImageData(img, 0, 0);
  }

  function drawAll() {
    drawHighlight();
    drawUi();
  }

  // ---- crisp vector layer: outline, active shape, handles, size label, brush ring
  const toScr = (x: number, y: number): [number, number] => [x * view.current.zoom + view.current.panX, y * view.current.zoom + view.current.panY];
  const toImg = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = wrap.current!.getBoundingClientRect(), v = view.current;
    return [(e.clientX - r.left - v.panX) / v.zoom, (e.clientY - r.top - v.panY) / v.zoom];
  };
  const handlePoints = (b: Box): Record<Handle, [number, number]> => {
    const [ax, ay] = toScr(b.x0, b.y0), [bx, by] = toScr(b.x1, b.y1), mx = (ax + bx) / 2, my = (ay + by) / 2;
    return { nw: [ax, ay], n: [mx, ay], ne: [bx, ay], e: [bx, my], se: [bx, by], s: [mx, by], sw: [ax, by], w: [ax, my] };
  };
  function drawUi() {
    const c = ui.current, w = wrap.current;
    if (!c || !w) return;
    if (hl.current.dirty) sample();
    const r = w.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) {
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    }
    const g = c.getContext("2d")!, P = props.current;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    const outline = hl.current.outline;
    if (outline && P.selection.ops.length > 0 && (P.showSelection || P.after)) {
      g.lineJoin = "miter";
      if (P.after) {
        // On a result: a faint outline so the eye knows where to look.
        g.globalAlpha = 0.8; g.strokeStyle = "#FFFFFF"; g.lineWidth = 1.5; g.setLineDash([4, 6]); g.stroke(outline);
        g.globalAlpha = 1;
      } else if (P.contrast) {
        g.setLineDash([]); g.strokeStyle = "#000000"; g.lineWidth = 3.5; g.stroke(outline);
        g.strokeStyle = css("--selection-contrast-outline", "#FFD400"); g.lineWidth = 1.75; g.stroke(outline);
      } else {
        g.setLineDash([]); g.strokeStyle = css("--selection-outline-under", "#FFFFFF"); g.lineWidth = 3; g.stroke(outline);
        g.setLineDash([6, 5]); g.strokeStyle = css("--selection-outline-over", "#1F1B16"); g.lineWidth = 1.5; g.stroke(outline);
      }
      g.setLineDash([]);
    }
    if (P.after || P.locked) return;
    const s = P.selection.activeShape;
    if (!s) return;
    const [ax, ay] = toScr(s.x0, s.y0), [bx, by] = toScr(s.x1, s.y1);
    g.strokeStyle = css("--coral", "#EE8457"); g.lineWidth = 1.5; g.setLineDash([3, 3]);
    g.strokeRect(Math.round(ax) + 0.5, Math.round(ay) + 0.5, Math.round(bx - ax), Math.round(by - ay));
    g.setLineDash([]);
    const touch = coarse(), pts = handlePoints(s);
    g.fillStyle = css("--handle-fill", "#FFFFFF"); g.strokeStyle = css("--handle-stroke", "#963C15"); g.lineWidth = 1.5;
    for (const hd of touch ? CORNERS : HANDLES) {
      const [hx, hy] = pts[hd];
      g.beginPath();
      if (touch) g.arc(hx, hy, 7.5, 0, Math.PI * 2);
      else g.roundRect(Math.round(hx) - 5, Math.round(hy) - 5, 10, 10, 2);
      g.fill(); g.stroke();
    }
    // Size label, centred under the shape (numbers read left to right in both languages).
    const label = `${s.x1 - s.x0} × ${s.y1 - s.y0} px`;
    g.font = `600 12px ${css("--font-sans", "sans-serif")}`;
    g.direction = "ltr";
    const tw = g.measureText(label).width, lw = tw + 20, lh = 24;
    let lx = (ax + bx) / 2 - lw / 2, ly = by + 10;
    if (ly + lh > r.height - 4) ly = ay - lh - 10;
    lx = Math.min(Math.max(lx, 4), r.width - lw - 4);
    g.fillStyle = css("--size-label-bg", "#963C15");
    g.beginPath(); g.roundRect(lx, ly, lw, lh, 8); g.fill();
    g.fillStyle = css("--size-label-text", "#FFFFFF"); g.textBaseline = "middle"; g.textAlign = "center";
    g.fillText(label, lx + lw / 2, ly + lh / 2 + 0.5);
    g.textAlign = "start"; g.textBaseline = "alphabetic";
  }

  // ---- pointer input
  useEffect(() => {
    const el = wrap.current!;
    type Drag = { type: "pan" | "split" | "free" | "create" | "move" | "resize" | "hold"; start?: [number, number]; orig?: Box; handle?: Handle; ox?: number; oy?: number };
    let drag: Drag | null = null;
    let space = false;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; mx: number; my: number } | null = null;

    const hit = (e: PointerEvent): Handle | "move" | null => {
      const s = props.current.selection.activeShape;
      if (!s) return null;
      const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const touch = e.pointerType === "touch" || coarse(), reach = touch ? 22 : 12;
      for (const h of touch ? CORNERS : HANDLES) { const [hx, hy] = handlePoints(s)[h]; if (Math.abs(x - hx) <= reach && Math.abs(y - hy) <= reach) return h; }
      const [ax, ay] = toScr(s.x0, s.y0), [bx, by] = toScr(s.x1, s.y1);
      return x >= ax && x <= bx && y >= ay && y <= by ? "move" : null;
    };
    const setSplit = (e: { clientX: number; clientY: number }) => { view.current.split = Math.min(1, Math.max(0, toImg(e)[0] / W)); apply(); };
    const pinchState = () => {
      const [a, b] = [...pointers.values()];
      const r = el.getBoundingClientRect();
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
    };
    const abandon = () => {
      // A second finger landed: drop whatever the first finger was drawing.
      const sel = props.current.selection;
      if (drag?.type === "create") sel.cancelShape();
      else if (drag?.type === "free") sel.dropLast();
      else if (drag?.type === "hold") props.current.onHold(false);
      drag = null;
    };

    const down = (e: PointerEvent) => {
      const P = props.current, sel = P.selection;
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) { abandon(); pinch = pinchState(); return; }
      if (pointers.size > 2) return;
      if (e.button === 1 || e.button === 2 || space) { drag = { type: "pan", ox: e.clientX - view.current.panX, oy: e.clientY - view.current.panY }; return; }
      if (e.button !== 0) return;
      if (P.after) {
        if (P.compare === "slider") { drag = { type: "split" }; setSplit(e); }
        else { drag = { type: "hold" }; P.onHold(true); } // press and hold = see before
        return;
      }
      if (P.locked) { drag = { type: "pan", ox: e.clientX - view.current.panX, oy: e.clientY - view.current.panY }; return; }
      const pt = toImg(e);
      if (P.tool === "free") {
        sel.startFree(P.mode, P.brush, pt);
        drag = { type: "free" };
        return;
      }
      const h = hit(e);
      if (h) { drag = { type: h === "move" ? "move" : "resize", handle: h === "move" ? undefined : h, start: pt, orig: { ...sel.activeShape! } }; return; }
      sel.startShape(P.tool, P.mode, fromDrag(pt, pt, false, false));
      drag = { type: "create", start: pt };
    };
    const move = (e: PointerEvent) => {
      const P = props.current, sel = P.selection, r = el.getBoundingClientRect();
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const n = pinchState(), v = view.current;
        v.panX += n.mx - pinch.mx; v.panY += n.my - pinch.my;
        pinch.mx = n.mx; pinch.my = n.my;
        if (pinch.d > 0) zoomAt(n.d / pinch.d, n.mx, n.my); else apply();
        pinch.d = n.d;
        return;
      }
      const ring = brushRing.current!, dia = P.brush * view.current.zoom;
      Object.assign(ring.style, { width: `${dia}px`, height: `${dia}px`, left: `${e.clientX - r.left - dia / 2}px`, top: `${e.clientY - r.top - dia / 2}px` });
      if (!drag) {
        if (P.after) el.style.cursor = P.compare === "slider" ? "ew-resize" : "default";
        else if (P.locked) el.style.cursor = "grab";
        else if (P.tool === "free") el.style.cursor = "none";
        else { const h = hit(e); el.style.cursor = !h ? "crosshair" : h === "move" ? "move" : `${CURSORS[h]}-resize`; }
        return;
      }
      if (drag.type === "pan") { view.current.panX = e.clientX - drag.ox!; view.current.panY = e.clientY - drag.oy!; apply(); return; }
      if (drag.type === "split") { setSplit(e); return; }
      if (drag.type === "hold") return;
      if (drag.type === "free") {
        for (const ce of e.getCoalescedEvents?.() ?? [e]) sel.extendFree(toImg(ce));
        return;
      }
      const pt = toImg(e);
      if (drag.type === "create") sel.updateShape(fromDrag(drag.start!, pt, e.shiftKey, e.altKey));
      else if (drag.type === "move") sel.updateShape(moveTo(drag.orig!, drag.orig!.x0 + pt[0] - drag.start![0], drag.orig!.y0 + pt[1] - drag.start![1], W, H));
      else if (drag.type === "resize") sel.updateShape(resize(drag.orig!, drag.handle!, pt, e.shiftKey));
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pinch) { if (pointers.size < 2) pinch = null; return; }
      const sel = props.current.selection, s = sel.activeShape;
      if (drag?.type === "create" && s && (s.x1 - s.x0 < 1 || s.y1 - s.y0 < 1)) sel.cancelShape(); // a click draws nothing
      if (drag?.type === "hold") props.current.onHold(false);
      drag = null;
      props.current.onChanged();
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    const leave = () => { brushRing.current!.style.display = "none"; };
    const enter = (e: PointerEvent) => {
      const P = props.current;
      brushRing.current!.style.display = P.tool === "free" && !P.after && !P.locked && e.pointerType === "mouse" ? "block" : "none";
    };
    const key = (e: KeyboardEvent) => { if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) space = e.type === "keydown"; };
    const resizeObs = new ResizeObserver(() => {
      if (!frame.current!.style.width) { fit(); return; } // the first fit ran before the area had a size
      placeOverlays(); hl.current.dirty = true; drawAll();
    });
    resizeObs.observe(el);
    const noMenu = (e: Event) => e.preventDefault();

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", noMenu);
    addEventListener("keydown", key);
    addEventListener("keyup", key);
    return () => {
      resizeObs.disconnect();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", noMenu);
      removeEventListener("keydown", key);
      removeEventListener("keyup", key);
    };
  }, [W, H]); // eslint-disable-line react-hooks/exhaustive-deps

  // The slider knob also works from the keyboard: arrows move it 5% (with Shift 20%).
  const knobKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.2 : 0.05, v = view.current;
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    v.split = Math.min(1, Math.max(0, v.split + dir * step));
    apply();
  };

  return (
    <div className="viewport" ref={wrap} data-testid="viewport">
      <div className="photo-frame" ref={frame}>
        <div className="stage" ref={stage}>
          <canvas ref={imgC} role="img" aria-label={p.text.photo} />
          <canvas ref={afterC} className="after" />
        </div>
      </div>
      <canvas ref={hlC} className="highlight" aria-hidden="true" />
      <canvas ref={ui} className="ui" aria-hidden="true" />
      <span ref={labelStart} className="photo-label" />
      <span ref={labelEnd} className="photo-label" />
      <div ref={splitLine} className="split-line" aria-hidden="true" />
      <div ref={splitKnob} className="split-knob" role="slider" tabIndex={0} aria-label={p.text.slider}
        aria-valuemin={0} aria-valuemax={100} onKeyDown={knobKey}><Arrows size={20} /></div>
      <div ref={brushRing} className="brush-ring" />
    </div>
  );
});

/**
 * Outline of the selected cells (value 2) in a screen-sized sample, as closed paths along pixel
 * edges. Each loop is one subpath, so dashes run continuously along it.
 */
export function trace(sm: Uint8Array, w: number, h: number): Path2D | null {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && sm[y * w + x] === 2;
  const W1 = w + 1;
  const next = new Map<number, number>(), extra = new Map<number, number>();
  const add = (a: number, b: number) => { if (next.has(a)) extra.set(a, b); else next.set(a, b); };
  for (let y = 0; y < h; y++) {
    for (let x = 0, i = y * w; x < w; x++, i++) {
      if (sm[i] !== 2) continue;
      if (!inside(x, y - 1)) add(y * W1 + x, y * W1 + x + 1);
      if (!inside(x + 1, y)) add(y * W1 + x + 1, (y + 1) * W1 + x + 1);
      if (!inside(x, y + 1)) add((y + 1) * W1 + x + 1, (y + 1) * W1 + x);
      if (!inside(x - 1, y)) add((y + 1) * W1 + x, y * W1 + x);
    }
  }
  if (!next.size) return null;
  const path = new Path2D();
  const take = (a: number): number | undefined => {
    const e = extra.get(a);
    if (e !== undefined) { extra.delete(a); return e; }
    const n = next.get(a);
    if (n !== undefined) next.delete(a);
    return n;
  };
  while (next.size || extra.size) {
    const start = next.size ? next.keys().next().value! : extra.keys().next().value!;
    let a = start, px = start % W1, py = (start - px) / W1;
    path.moveTo(px, py);
    let dx = 0, dy = 0;
    for (let guard = 0; guard < 4 * (w + 1) * (h + 1); guard++) {
      const b = take(a);
      if (b === undefined) break;
      const bx = b % W1, by = (b - bx) / W1, ndx = Math.sign(bx - (a % W1)), ndy = Math.sign(by - Math.floor(a / W1));
      // Only emit corners: straight runs become one segment.
      if ((ndx !== dx || ndy !== dy) && (dx || dy)) path.lineTo(a % W1, Math.floor(a / W1));
      dx = ndx; dy = ndy;
      a = b;
      if (a === start) break;
    }
    path.lineTo(a % W1, Math.floor(a / W1));
    path.closePath();
  }
  return path;
}
