import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ApiError, type JobView, type Provider, forgetEdit, getEdit, getResult, startEdit } from "./api";
import { LeaveDialog, ShortcutsDialog } from "./components/Common";
import { ConnectDialog } from "./components/ConnectDialog";
import { DesktopEditor, PhoneEditor } from "./components/Editor";
import { Header } from "./components/Header";
import { StartScreen } from "./components/StartScreen";
import { type Compare, type Tool, type ViewportHandle } from "./components/Viewport";
import { type Connections, loadConnections, otherProvider, saveConnections } from "./connection";
import { type Failure, kindFor } from "./failures";
import { useI18n } from "./i18n";
import { type OpenProblem, type Picture, MAX_PIXELS, checkFile, download, loadPicture, maskToPng, thumbnail } from "./imageio";
import { Selection } from "./selection/document";
import type { Mode } from "./selection/raster";
import { fromNumbers } from "./selection/shapes";

export type Version = Picture & { label: string; thumb: string };
export type Result = { job: JobView; picture: Picture; thumb: string; provider: Provider };
export type ConnectState = { initial: Provider; rejected: boolean; then: null | { provider?: Provider } };

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !["checkbox", "radio", "range"].includes(t.type));
const TIP_KEY = "pixi.tipSeen";
const seen = () => { try { return localStorage.getItem(TIP_KEY) === "1"; } catch { return false; } };

function useMedia(q: string) {
  const [m, set] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q), on = () => set(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

export default function App() {
  const { t, dir } = useI18n();
  const phone = useMedia("(max-width: 767px)");

  // ---- photo and versions
  const [versions, setVersions] = useState<Version[]>([]);
  const [current, setCurrent] = useState(0);
  const [file, setFile] = useState({ name: "photo", full: "photo.png" });
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<OpenProblem | null>(null);
  const [notDownloaded, setNotDownloaded] = useState(0);
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  // ---- selection
  const [selection, setSelection] = useState<Selection | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [tool, setTool] = useState<Tool>("rect");
  const [mode, setMode] = useState<Mode>("add");
  const [brush, setBrush] = useState(40);
  const [showSel, setShowSel] = useState(true);
  const [contrast, setContrast] = useState(false);
  const [keptSel, setKeptSel] = useState(false); // the selection was carried over from the last kept edit
  const [zoom, setZoom] = useState(1);
  const [tip, setTip] = useState(false);
  const view = useRef<ViewportHandle>(null);

  // ---- AI and edits
  const [conns, setConns] = useState<Connections>(loadConnections);
  const [connect, setConnect] = useState<ConnectState | null>(null);
  const [instruction, setInstruction] = useState("");
  const [job, setJob] = useState<JobView | null>(null);
  const [retried, setRetried] = useState(false);
  const [started, setStarted] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [result, setResult] = useState<Result | null>(null);
  const [compare, setCompare] = useState<Compare>("after");
  const [hold, setHold] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [shortcuts, setShortcuts] = useState(false);
  const cancelled = useRef(false);
  const instructionBox = useRef<HTMLTextAreaElement>(null);

  const pic = versions[current];
  const shape = selection?.activeShape ?? null;
  const busy = !!job && (job.status === "queued" || job.status === "running");
  const hasArea = !!selection && selection.ops.some((o) => o.mode === "add");

  const updateConns = (c: Connections) => { setConns(c); saveConnections(c); };

  // ---- opening a photo
  const reallyOpen = async (f: File) => {
    setProblem(null);
    const bad = checkFile(f);
    if (bad) { setProblem(bad); return reset(); }
    setOpening(f.name);
    try {
      const p = await loadPicture(f);
      if (p.W * p.H > MAX_PIXELS) { setProblem("tooLarge"); return reset(); }
      versions.forEach((v) => URL.revokeObjectURL(v.thumb));
      setVersions([{ ...p, label: "", thumb: await thumbnail(p.bitmap) }]);
      setCurrent(0);
      setFile({ name: f.name.replace(/\.[^.]+$/, "") || "photo", full: f.name });
      setSelection(new Selection(p.W, p.H));
      setResult(null); setJob(null); setFailure(null); setKeptSel(false); setNotDownloaded(0);
      setInstruction(""); setTool("rect"); setMode("add");
      setBrush(Math.max(4, Math.round(Math.min(p.W, p.H) / 60)));
    } catch {
      setProblem("damaged");
      reset();
    } finally {
      setOpening(null);
    }
  };
  const reset = () => { if (versions.length) return; setSelection(null); };
  const open = (f: File) => { if (notDownloaded > 0) setPendingFile(f); else reallyOpen(f); };

  // ---- running an edit
  const runEdit = async (provider: Provider, key = conns.keys[provider]) => {
    if (!pic || !selection) return;
    if (!key) { setConnect({ initial: provider, rejected: false, then: { provider } }); return; }
    selection.commit();
    if (selection.isEmpty()) { redraw(); return; }
    setFailure(null); setResult(null); setRetried(false); setCompare("after"); setHold(false);
    cancelled.current = false;
    setStarted(Date.now()); setNow(Date.now());
    setJob({ id: "", status: "queued", stage: "preparing", message: "" });
    try {
      const mask = await maskToPng(selection.mask, selection.W, selection.H);
      let j = await startEdit(pic.blob, mask, instruction.trim(), provider, key);
      setJob(j);
      while (j.status === "queued" || j.status === "running") {
        await new Promise((r) => setTimeout(r, 1000));
        if (cancelled.current) { forgetEdit(j.id); return; }
        j = await getEdit(j.id);
        if (j.stage === "retrying") setRetried(true);
        setJob(j);
      }
      if (cancelled.current) { forgetEdit(j.id); return; }
      if (j.status === "failed") throw new ApiError(j.error?.code ?? "internal", j.error?.message ?? j.message);
      const picture = await loadPicture(await getResult(j.result_url!));
      setResult({ job: j, picture, thumb: await thumbnail(picture.bitmap), provider });
      setJob(null);
    } catch (e) {
      setJob(null);
      if (cancelled.current) return;
      const code = e instanceof ApiError ? e.code : "internal";
      if (code === "invalid_key") { setConnect({ initial: provider, rejected: true, then: { provider } }); return; }
      setFailure({ kind: kindFor(code), provider });
    }
  };
  const apply = () => {
    if (!selection || !hasArea || !instruction.trim()) return;
    if (!conns.active) { setConnect({ initial: "gemini", rejected: false, then: {} }); return; }
    runEdit(conns.active);
  };
  const cancel = () => { cancelled.current = true; setJob(null); };
  const tryOther = (from: Provider) => {
    const other = otherProvider(from);
    discard();
    if (conns.keys[other]) { updateConns({ ...conns, active: other }); runEdit(other); }
    else setConnect({ initial: other, rejected: false, then: { provider: other } });
  };
  const onConnected = (provider: Provider, key: string, remember: boolean) => {
    const then = connect?.then;
    updateConns({ active: provider, keys: { ...conns.keys, [provider]: key }, remember });
    setConnect(null);
    if (then) runEdit(provider, key);
  };

  const accept = async () => {
    if (!result || !selection) return;
    const keep = selection.ops;
    const next = [...versions.slice(0, current + 1), { ...result.picture, label: instruction.trim(), thumb: result.thumb }];
    versions.slice(current + 1).forEach((v) => URL.revokeObjectURL(v.thumb));
    setVersions(next);
    setCurrent(next.length - 1);
    // Same photo size, so the same selection still fits: handy for refining the same area.
    setSelection(Selection.restore(result.picture.W, result.picture.H, keep));
    setKeptSel(true);
    setInstruction("");
    setNotDownloaded((n) => n + 1);
    forgetEdit(result.job.id);
    setResult(null); setJob(null);
  };
  const discard = () => {
    if (result) { forgetEdit(result.job.id); URL.revokeObjectURL(result.thumb); }
    setResult(null); setJob(null); setHold(false);
  };
  const pickVersion = (i: number) => {
    if (busy || result) return;
    setCurrent(i);
    if (selection) setSelection(Selection.restore(versions[i].W, versions[i].H, selection.ops));
  };
  const save = (i = current) => {
    if (i <= 0) return;
    download(versions[i].blob, `${file.name}-pixi-v${i}.png`);
    setNotDownloaded(0);
  };

  // ---- the first-time tip: shown once, when the first shape is drawn
  const onChanged = useCallback(() => {
    redraw();
    if (selection && selection.ops.length > 0 && !seen()) setTip(true);
  }, [selection]);
  const closeTip = () => { setTip(false); try { localStorage.setItem(TIP_KEY, "1"); } catch { /* ignore */ } };

  // A changed selection is no longer "the one kept from the last edit".
  const opsCount = selection?.ops.length ?? 0;
  const lastOps = useRef(opsCount);
  useEffect(() => { if (opsCount !== lastOps.current) setKeptSel(false); lastOps.current = opsCount; }, [opsCount]);

  // ---- elapsed time while working
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [busy]);

  // ---- offline: retry by itself when the browser is back online
  useEffect(() => {
    if (failure?.kind !== "offline") return;
    const on = () => runEdit(failure.provider);
    addEventListener("online", on);
    return () => removeEventListener("online", on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- unsaved work: the browser's own prompt when the tab closes
  useEffect(() => {
    if (!notDownloaded) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [notDownloaded]);

  // ---- keyboard shortcuts, by key position (event.code) so they work with a Hebrew layout
  const modal = !!connect || shortcuts || !!pendingFile;
  const onKey = useCallback((e: KeyboardEvent) => {
    if (!selection || modal) return;
    if (result) {
      if (e.code === "Backslash" && !isTyping(e.target)) { e.preventDefault(); setHold(e.type === "keydown"); }
      return;
    }
    if (e.type !== "keydown" || isTyping(e.target)) return;
    const c = e.code, sel = selection;
    if (c === "Equal" || c === "NumpadAdd") { view.current?.zoomBy(1.25); return; }
    if (c === "Minus" || c === "NumpadSubtract") { view.current?.zoomBy(0.8); return; }
    if (c === "KeyF" && !e.ctrlKey && !e.metaKey) { view.current?.fit(); return; }
    if (busy) return;
    if ((e.ctrlKey || e.metaKey) && c === "KeyZ") { e.preventDefault(); e.shiftKey ? sel.redo() : sel.undo(); redraw(); return; }
    if ((e.ctrlKey || e.metaKey) && c === "KeyY") { e.preventDefault(); sel.redo(); redraw(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (c === "KeyR") setTool("rect");
    else if (c === "KeyO") setTool("ellipse");
    else if (c === "KeyB") setTool("free");
    else if (c === "KeyX") setMode((m) => (m === "add" ? "sub" : "add"));
    else if (c === "BracketLeft") setBrush((b) => Math.max(1, b - 5));
    else if (c === "BracketRight") setBrush((b) => b + 5);
    else if (e.key === "Enter") sel.commit();
    else if (e.key === "Escape") sel.cancelShape();
    else if (shape && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const st = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -st : e.key === "ArrowRight" ? st : 0;
      const dy = e.key === "ArrowUp" ? -st : e.key === "ArrowDown" ? st : 0;
      const w = shape.x1 - shape.x0, h = shape.y1 - shape.y0;
      const x0 = Math.min(Math.max(0, shape.x0 + dx), sel.W - w), y0 = Math.min(Math.max(0, shape.y0 + dy), sel.H - h);
      sel.updateShape({ x0, y0, x1: x0 + w, y1: y0 + h });
    } else return;
    redraw();
  }, [selection, shape, modal, result, busy]);
  useEffect(() => {
    addEventListener("keydown", onKey);
    addEventListener("keyup", onKey);
    return () => { removeEventListener("keydown", onKey); removeEventListener("keyup", onKey); };
  }, [onKey]);

  // Switching tool or mode finishes the current shape first, so "draw a rectangle, then Subtract
  // a circle" never turns the rectangle itself into a subtraction.
  useEffect(() => { selection?.commit(); redraw(); }, [tool, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  const setNumber = (field: "x" | "y" | "w" | "h", value: string) => {
    if (!shape || !selection || value === "" || Number.isNaN(Number(value))) return;
    const cur = { x: shape.x0, y: shape.y0, w: shape.x1 - shape.x0, h: shape.y1 - shape.y0, [field]: Number(value) };
    selection.updateShape(fromNumbers(cur.x, cur.y, cur.w, cur.h, selection.W, selection.H));
    redraw();
  };

  const header = (
    <Header phone={phone} file={pic ? { name: file.full, W: pic.W, H: pic.H } : null} notDownloaded={notDownloaded}
      conns={conns} busy={busy} onOpen={open} onShortcuts={() => setShortcuts(true)}
      onConnect={(p) => setConnect({ initial: p ?? (conns.active ? otherProvider(conns.active) : "gemini"), rejected: false, then: null })}
      onUse={(p) => updateConns({ ...conns, active: p })}
      onDisconnect={(p) => {
        const keys = { ...conns.keys }; delete keys[p];
        const left = Object.keys(keys) as Provider[];
        updateConns({ ...conns, keys, active: conns.active === p ? left[0] ?? null : conns.active });
      }}
      phoneMenu={phone && pic ? { versions, current, busy: busy || !!result, pick: pickVersion, save: () => save() } : null} />
  );

  const dialogs = (
    <>
      {connect && (
        <ConnectDialog conns={conns} initial={connect.initial} rejected={connect.rejected} applyAfter={!!connect.then}
          onConnect={onConnected} onClose={() => setConnect(null)} />
      )}
      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
      {pendingFile && (
        <LeaveDialog file={file.full} edits={notDownloaded} onCancel={() => setPendingFile(null)}
          onOpen={() => { const f = pendingFile; setPendingFile(null); reallyOpen(f); }}
          onDownloadThenOpen={() => { const f = pendingFile; save(current > 0 ? current : versions.length - 1); setPendingFile(null); reallyOpen(f); }} />
      )}
    </>
  );

  if (!pic || !selection) {
    return (
      <div className="app" dir={dir}>
        {header}
        <StartScreen opening={opening} problem={problem} onFile={open} />
        {dialogs}
      </div>
    );
  }

  const ed: Ed = {
    pic, versions, current, selection, shape, tool, mode, brush, showSel, contrast, keptSel, zoom, tip,
    conns, instruction, job, retried, elapsed: Math.max(0, Math.floor((now - started) / 1000)),
    result, compare, hold, failure, busy, hasArea, view, instructionBox,
    setTool, setMode, setBrush, setShowSel, setContrast, setZoom, setCompare, setHold, closeTip, onChanged, redraw,
    setInstruction: (s) => { setInstruction(s); if (failure) setFailure(null); },
    setNumber, apply, cancel, accept, discard, tryOther, pickVersion, save: () => save(),
    again: () => { const p = result?.provider ?? failure?.provider ?? conns.active; discard(); if (p) runEdit(p); },
    act: (a) => {
      const f = failure;
      setFailure(null);
      if (!f) return;
      if (a === "again") runEdit(f.provider);
      else if (a === "other") tryOther(f.provider);
      else if (a === "describe") instructionBox.current?.focus();
    },
    t,
  };

  return (
    <div className={`app ${phone ? "phone" : ""}`} dir={dir}>
      {header}
      {phone ? <PhoneEditor ed={ed} /> : <DesktopEditor ed={ed} />}
      {dialogs}
    </div>
  );
}

export type Ed = {
  pic: Version; versions: Version[]; current: number; selection: Selection; shape: Selection["activeShape"];
  tool: Tool; mode: Mode; brush: number; showSel: boolean; contrast: boolean; keptSel: boolean; zoom: number; tip: boolean;
  conns: Connections; instruction: string; job: JobView | null; retried: boolean; elapsed: number;
  result: Result | null; compare: Compare; hold: boolean; failure: Failure | null; busy: boolean; hasArea: boolean;
  view: React.RefObject<ViewportHandle>; instructionBox: React.RefObject<HTMLTextAreaElement>;
  setTool(t: Tool): void; setMode(m: Mode): void; setBrush(n: number): void; setShowSel(b: boolean): void; setContrast(b: boolean): void;
  setZoom(z: number): void; setCompare(c: Compare): void; setHold(b: boolean): void; closeTip(): void; onChanged(): void; redraw(): void;
  setInstruction(s: string): void; setNumber(f: "x" | "y" | "w" | "h", v: string): void;
  apply(): void; cancel(): void; accept(): void; discard(): void; again(): void; tryOther(from: Provider): void;
  act(a: import("./failures").Action): void; pickVersion(i: number): void; save(): void;
  t: ReturnType<typeof useI18n>["t"];
};
