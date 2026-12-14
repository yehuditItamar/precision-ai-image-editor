/** The editor screens (design: editor-*, working-*, result-*, versions*, phone-*). */
import type { ReactNode } from "react";
import type { Ed } from "../App";
import { PROVIDER_LINKS, otherProvider } from "../connection";
import { ACTIONS } from "../failures";
import { useI18n } from "../i18n";
import type { Op } from "../selection/raster";
import { Kbd } from "./Common";
import * as I from "./Icons";
import { type Compare, type PhotoLabel, type Tool, Viewport } from "./Viewport";

// ---------------------------------------------------------------- desktop

export function DesktopEditor({ ed }: { ed: Ed }) {
  return (
    <div className="workspace">
      <ToolRail ed={ed} />
      <main className="canvas-area">
        <ContextBar ed={ed} />
        <div className="canvas-wrap">
          <Canvas ed={ed} />
          {ed.tip && !ed.result && !ed.busy && <Tip ed={ed} />}
        </div>
      </main>
      <aside className="side-panel" aria-label={ed.t(ed.busy ? "working.panel" : ed.result ? "result.panel" : "panel.label")}>
        {ed.busy ? <WorkingCards ed={ed} /> : ed.result ? <><ResultCard ed={ed} /><VersionsCard ed={ed} /></> : (
          <>
            {ed.versions.length === 1 && <SelectCard ed={ed} />}
            <DescribeCard ed={ed} />
            <ApplyCard ed={ed} />
            <VersionsCard ed={ed} />
          </>
        )}
      </aside>
    </div>
  );
}

const TOOLS: [Tool, string, string, (p: { size?: number }) => ReactNode][] = [
  ["rect", "tools.rect", "R", I.Rect], ["ellipse", "tools.ellipse", "O", I.Ellipse], ["free", "tools.free", "B", I.Free],
];

function ToolRail({ ed }: { ed: Ed }) {
  const { t } = ed, locked = ed.busy || !!ed.result, sel = ed.selection;
  const lock = locked ? { "aria-disabled": true as const } : {};
  const guard = (f: () => void) => () => { if (!locked) f(); };
  return (
    <nav className="tool-rail" aria-label={t(ed.busy ? "tools.lockedLabel" : "tools.label")}>
      {TOOLS.map(([id, label, key, Icon]) => (
        <button key={id} className="tool-button" type="button" aria-pressed={ed.tool === id} aria-label={`${t(label)} (${key})`} title={`${t(label)} (${key})`}
          {...lock} onClick={guard(() => ed.setTool(id))}>
          <span className="tool-icon"><Icon /></span><span className="tool-label">{t(label)}</span>
        </button>
      ))}
      {!ed.busy && !ed.result && (
        <>
          <div className="rail-divider" />
          <div role="group" aria-label={`${t("tools.addSub")} (X)`} className="mode-group">
            <button className="tool-button mode-add" type="button" aria-pressed={ed.mode === "add"} title={`${t("tools.add")} (X)`} onClick={() => ed.setMode("add")}>
              <span className="tool-icon"><I.Plus size={18} /></span><span className="tool-label">{t("tools.add")}</span>
            </button>
            <button className="tool-button mode-subtract" type="button" aria-pressed={ed.mode === "sub"} title={`${t("tools.subtract")} (X)`} onClick={() => ed.setMode("sub")}>
              <span className="tool-icon"><I.Minus size={18} /></span><span className="tool-label">{t("tools.subtract")}</span>
            </button>
          </div>
          <div className="rail-divider" />
          <button className="icon-button" type="button" aria-label={`${t("tools.undo")} (Ctrl+Z)`} title={`${t("tools.undo")} (Ctrl+Z)`} disabled={!sel.canUndo}
            onClick={() => { sel.undo(); ed.redraw(); }}><I.Undo className="flip-rtl" /></button>
          <button className="icon-button" type="button" aria-label={`${t("tools.redo")} (Ctrl+Shift+Z)`} title={`${t("tools.redo")} (Ctrl+Shift+Z)`} disabled={!sel.canRedo}
            onClick={() => { sel.redo(); ed.redraw(); }}><I.Redo className="flip-rtl" /></button>
          <button className="icon-button" type="button" aria-label={t("tools.clear")} title={t("tools.clear")} disabled={!sel.canUndo}
            onClick={() => { sel.clear(); ed.redraw(); }}><I.Trash /></button>
          <span className="grow" />
          <button className="icon-button" type="button" aria-pressed={ed.showSel} aria-label={t("tools.showHighlight")} title={t("tools.showHighlight")}
            onClick={() => ed.setShowSel(!ed.showSel)}><I.Eye /></button>
          <button className="icon-button" type="button" aria-pressed={ed.contrast} aria-label={t("tools.contrast")} title={t("tools.contrast")}
            onClick={() => ed.setContrast(!ed.contrast)}><I.Contrast /></button>
        </>
      )}
    </nav>
  );
}

export function summary(ops: Op[], t: Ed["t"]): string {
  const count = (mode: "add" | "sub") => (["rect", "ellipse", "free"] as const).map((k) => {
    const n = ops.filter((o) => o.kind === k && o.mode === mode).length;
    return n === 0 ? "" : n === 1 ? t(`context.${k}1`) : t(`context.${k}N`, { n });
  }).filter(Boolean).join(t("context.and"));
  const add = count("add"), sub = count("sub");
  return t("context.summary", { parts: add + (sub ? t("context.minus") + sub : "") });
}

function ContextBar({ ed }: { ed: Ed }) {
  const { t } = ed, s = ed.shape;
  let body: ReactNode;
  if (ed.result) {
    body = <><CompareControl ed={ed} /><span className="context-hint">{t("context.hold1")}<Kbd>\</Kbd>{t("context.hold2")}</span></>;
  } else if (ed.busy) {
    body = <span className="context-hint strong"><I.Lock size={16} />{t("context.locked")}</span>;
  } else if (s) {
    const tool = t(s.kind === "rect" ? "tools.rect" : "tools.ellipse"), mode = t(s.mode === "add" ? "tools.add" : "tools.subtract");
    body = (
      <>
        <span className={`mode-chip ${s.mode === "sub" ? "sub" : ""}`}>{tool} · {mode}</span>
        <ShapeFields ed={ed} />
        <button className="btn btn-small btn-primary" type="button" onClick={() => { ed.selection.commit(); ed.redraw(); }}>{t("context.done")}<kbd className="on-primary">Enter</kbd></button>
        <button className="btn btn-small" type="button" onClick={() => { ed.selection.cancelShape(); ed.redraw(); }}>{t("context.cancel")}<kbd>Esc</kbd></button>
      </>
    );
  } else if (ed.tool === "free") {
    body = <BrushSize ed={ed} />;
  } else {
    body = <span className="context-hint">{ed.keptSel ? t("context.kept") : ed.selection.ops.length ? summary(ed.selection.ops, t) : t("context.empty")}</span>;
  }
  return (
    <div className="context-bar" role="toolbar" aria-label={t("context.shapeSettings")}>
      {body}
      <span className="grow" />
      <ZoomGroup ed={ed} />
    </div>
  );
}

function ShapeFields({ ed, phone }: { ed: Ed; phone?: boolean }) {
  const s = ed.shape!, { t } = ed;
  const vals = { x: s.x0, y: s.y0, w: s.x1 - s.x0, h: s.y1 - s.y0 };
  return (
    <>
      {(["x", "y", "w", "h"] as const).map((f) => (
        <label key={f} className={phone ? "phone-field" : "shape-field"}>
          <span>{t(`context.${f}`)}</span>
          <input type="number" inputMode="numeric" dir="ltr" min={f === "w" || f === "h" ? 1 : 0} value={vals[f]}
            onChange={(e) => ed.setNumber(f, e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { ed.selection.commit(); ed.redraw(); } }} />
        </label>
      ))}
    </>
  );
}

function BrushSize({ ed }: { ed: Ed }) {
  return (
    <label className="brush-size">
      <span>{ed.t("context.brush")}</span>
      <input type="range" min={1} max={400} value={ed.brush} onChange={(e) => ed.setBrush(+e.target.value)} />
      <input type="number" className="brush-number" dir="ltr" min={1} max={400} value={ed.brush} aria-label={ed.t("context.brush")}
        onChange={(e) => e.target.value && ed.setBrush(Math.max(1, +e.target.value))} />
      <span className="ltr muted">{ed.t("context.px")}</span>
      <span className="context-hint"><Kbd>[</Kbd> <Kbd>]</Kbd></span>
    </label>
  );
}

function ZoomGroup({ ed }: { ed: Ed }) {
  const { t } = ed;
  return (
    <div role="group" aria-label={t("context.zoom")} className="zoom-group">
      <button className="icon-button small" type="button" aria-label={t("context.zoomOut")} title={t("context.zoomOut")} onClick={() => ed.view.current?.zoomBy(0.8)}><I.Minus size={18} width={2} /></button>
      <span className="ltr zoom-pct">{Math.round(ed.zoom * 100)}%</span>
      <button className="icon-button small" type="button" aria-label={t("context.zoomIn")} title={t("context.zoomIn")} onClick={() => ed.view.current?.zoomBy(1.25)}><I.Plus size={18} width={2} /></button>
      <button className="btn btn-small fit-button" type="button" onClick={() => ed.view.current?.fit()}>{t("context.fit")}<kbd>F</kbd></button>
    </div>
  );
}

function CompareControl({ ed, big }: { ed: Ed; big?: boolean }) {
  const { t } = ed;
  const opts: Compare[] = ["before", "after", "slider"];
  return (
    <div className={`compare ${big ? "big" : ""}`} role="radiogroup" aria-label={t("context.compare")}
      onKeyDown={(e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        const rtl = document.documentElement.dir === "rtl";
        const next = opts[(opts.indexOf(ed.compare) + (rtl ? -d : d) + 3) % 3];
        ed.setCompare(next);
        (e.currentTarget.querySelector(`[data-v=${next}]`) as HTMLElement | null)?.focus();
      }}>
      {opts.map((o) => (
        <button key={o} data-v={o} className="compare-option" type="button" role="radio" aria-checked={ed.compare === o}
          tabIndex={ed.compare === o ? 0 : -1} onClick={() => ed.setCompare(o)}>{t(`context.${o}`)}</button>
      ))}
    </div>
  );
}

function Canvas({ ed }: { ed: Ed }) {
  const { t } = ed;
  const label: PhotoLabel | null = ed.current > 0 ? { text: t("canvas.version", { n: ed.current }), tone: "violet" } : null;
  return (
    <Viewport ref={ed.view} picture={ed.pic.bitmap} after={ed.result?.picture.bitmap ?? null} compare={ed.compare} holdBefore={ed.hold}
      selection={ed.selection} showSelection={ed.showSel} contrast={ed.contrast} tool={ed.tool} mode={ed.mode} brush={ed.brush}
      locked={ed.busy} working={ed.busy} rtl={document.documentElement.dir === "rtl"} label={label}
      text={{ before: t("canvas.before"), after: t("canvas.after"), slider: t("canvas.sliderAria"), photo: t("canvas.photoAlt") }}
      onChanged={ed.onChanged} onZoom={ed.setZoom} onHold={ed.setHold} />
  );
}

function Tip({ ed }: { ed: Ed }) {
  const { t } = ed;
  return (
    <aside className="tip" aria-label={t("canvas.tip")}>
      <span className="step-badge badge-violet tip-badge">{t("canvas.tip")}</span>
      <div className="tip-text">{t("canvas.tip1")}<Kbd>Shift</Kbd>{t("canvas.tip2")}<Kbd>Alt</Kbd>{t("canvas.tip3")}</div>
      <button className="btn btn-small" type="button" onClick={ed.closeTip}>{t("canvas.gotIt")}</button>
    </aside>
  );
}

// ---------------------------------------------------------------- panel cards

function StepHead({ n, tone, title, state, htmlFor, id }: { n: ReactNode; tone: string; title: string; state?: string; htmlFor?: string; id?: string }) {
  return (
    <h2 className="step-head" id={id}>
      <span className={`step-badge badge-${tone}`}>{n}</span>
      {htmlFor ? <label htmlFor={htmlFor}>{title}</label> : title}
      {state && <span className="step-state"><I.Check size={14} />{state}</span>}
    </h2>
  );
}

function SelectCard({ ed }: { ed: Ed }) {
  return (
    <section className="panel-card tight">
      <StepHead n="1" tone="teal" title={ed.t("panel.card1")} state={ed.hasArea ? ed.t("panel.selected") : undefined} />
      <p className="hint-line">{ed.t("panel.card1Body")}</p>
    </section>
  );
}

function DescribeCard({ ed, phone }: { ed: Ed; phone?: boolean }) {
  const { t } = ed, next = ed.versions.length > 1;
  return (
    <section className={phone ? "sheet-section" : "panel-card"}>
      <StepHead n="2" tone="violet" title={t(next ? "panel.card2Next" : "panel.card2")} htmlFor="instruction"
        state={!phone && ed.instruction.trim() ? t("panel.ready") : undefined} />
      <textarea id="instruction" ref={ed.instructionBox} className={`instruction-box ${ed.instruction.trim() ? "filled" : ""}`} maxLength={500}
        placeholder={t(next ? "panel.placeholderNext" : "panel.placeholder")} value={ed.instruction}
        onChange={(e) => ed.setInstruction(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ed.apply(); } }} />
      {!phone && <div className="counter"><span className="ltr">{ed.instruction.length} / 500</span></div>}
    </section>
  );
}

function ApplyCard({ ed, phone }: { ed: Ed; phone?: boolean }) {
  const { t } = ed;
  const reason = !ed.hasArea ? t("panel.reasonArea") : !ed.instruction.trim() ? t("panel.reasonDescribe") : "";
  const older = ed.current < ed.versions.length - 1;
  const f = ed.failure;
  const body = (
    <>
      {older && !f && (
        <div className="notice notice-warn"><I.Info size={18} />
          <span>{t("panel.replaceWarn", { cur: ed.current === 0 ? t("panel.curOriginal") : t("panel.curVersion", { n: ed.current }) })}</span>
        </div>
      )}
      {f ? <FailureNotice ed={ed} /> : (
        <>
          {!ed.conns.active && !phone && <div className="not-connected"><I.Link size={16} />{t("panel.notConnected")}</div>}
          <button className="btn btn-primary btn-apply" type="button" aria-disabled={!!reason} aria-describedby="applyReason" onClick={ed.apply}>{t("panel.apply")}</button>
          <div id="applyReason" className="reason-line">{phone && reason ? `${reason}` : reason}</div>
        </>
      )}
    </>
  );
  if (phone) return <div className="sheet-section">{body}</div>;
  return (
    <section className="panel-card">
      <StepHead n="3" tone="coral" title={t("panel.card3")} />
      {body}
    </section>
  );
}

function FailureNotice({ ed }: { ed: Ed }) {
  const { t } = ed, f = ed.failure!;
  const vars = { company: t(`providers.${f.provider}.company`), other: t(`providers.${otherProvider(f.provider)}.short`) };
  const billing = PROVIDER_LINKS[f.provider].billing;
  return (
    <>
      <div className="notice notice-error stacked" role="alert">
        <div className="notice-row"><I.Alert size={18} /><span>{t(`errors.${f.kind}`, vars)}</span></div>
        <div className="notice-actions">
          {ACTIONS[f.kind].map((a) => a === "billing" ? (billing && (
            <a key={a} className="btn btn-small" href={billing} target="_blank" rel="noreferrer noopener">{t("actions.billing", vars)}</a>
          )) : (
            <button key={a} className="btn btn-small" type="button" onClick={() => ed.act(a)}>{t(`actions.${a}`, vars)}</button>
          ))}
        </div>
      </div>
      <p className="hint-line">{t("panel.keptNote")}</p>
    </>
  );
}

function VersionsCard({ ed }: { ed: Ed }) {
  const { t } = ed, last = ed.versions.length - 1, older = ed.current < last, locked = ed.busy || !!ed.result;
  return (
    <section className="panel-card versions-card" aria-labelledby="versionsHeading">
      <StepHead id="versionsHeading" n={<I.History size={15} />} tone="sun" title={t("versions.title")} />
      <ol className="version-list">
        {ed.versions.map((v, i) => (
          <li key={i}>
            <button type="button" className="version-item" aria-current={!ed.result && i === ed.current} aria-disabled={locked || undefined} onClick={() => ed.pickVersion(i)}>
              <img className="version-thumb" src={v.thumb} alt="" />
              {i > 0 && <span className="version-number">{i}</span>}
              <span className="version-text">
                <span className="version-label">{i === 0 ? t("versions.original") : v.label}</span>
                {!ed.result && <span className="version-meta">{i === ed.current ? t("versions.showing") : i === 0 && last > 0 ? t("versions.asOpened") : i === last ? t("versions.latest") : ""}</span>}
              </span>
            </button>
          </li>
        ))}
        {ed.result && (
          <li>
            <div className="version-item pending">
              <img className="version-thumb" src={ed.result.thumb} alt="" />
              <span className="version-number">{ed.current + 1}</span>
              <span className="version-text"><span className="version-label">{ed.instruction}</span><span className="version-meta">{t("versions.notKept")}</span></span>
            </div>
          </li>
        )}
      </ol>
      {ed.versions.length === 1 && !ed.result && <p className="hint-line small">{t("versions.note")}</p>}
      <span className="grow" />
      {!ed.result && (
        <div className="download">
          <button className={`btn ${older && ed.current > 0 ? "btn-primary" : ""} download-button`} type="button"
            aria-disabled={ed.current === 0} aria-describedby="downloadNote" onClick={ed.save}>
            <I.Download size={18} />{ed.current > 0 ? t("versions.downloadVersion", { n: ed.current }) : t("versions.download")}
          </button>
          <div id="downloadNote" className="download-note">
            {ed.current > 0 ? t("versions.sizeLine", { size: `${ed.pic.W} × ${ed.pic.H}` }) : last > 0 ? t("versions.originalNote") : ""}
          </div>
        </div>
      )}
    </section>
  );
}

const STAGES = ["preparing", "editing", "checking"] as const;

function WorkingCards({ ed, phone }: { ed: Ed; phone?: boolean }) {
  const { t } = ed, stage = ed.job?.stage ?? "preparing";
  const idx = stage === "queued" || stage === "preparing" ? 0 : stage === "editing" ? 1 : stage === "checking" ? 2 : 3;
  const rows = ed.retried ? [...STAGES, "retrying" as const] : [...STAGES];
  const cur = ed.retried ? 3 : idx; // after a retry, "Trying again" stays current until the result arrives
  const time = `${Math.floor(ed.elapsed / 60)}:${String(ed.elapsed % 60).padStart(2, "0")}`;
  const card = (
    <section className={phone ? "sheet-section working" : "panel-card working"}>
      <div className="card-title">
        <div className="icon-tile violet" aria-hidden="true"><I.Sparkle size={22} /></div>
        <div>
          <h2>{t("working.title")}</h2>
          <p className="quote">“{ed.instruction.trim()}”</p>
        </div>
      </div>
      <div className="progress-track" role="progressbar" aria-label={t("working.panel")} aria-valuetext={t(`working.${rows[cur]}`)}><div className="progress-run" /></div>
      <ol className="stage-list" aria-live="polite">
        {rows.map((r, i) => (
          <li key={r} className={`stage-row ${i === cur ? "current" : i < cur ? "done" : "todo"}`}>
            <span className="stage-dot">{i < cur ? <I.Check size={15} /> : i === cur ? <span className="stage-pulse" aria-hidden="true" /> : null}</span>
            <span>{t(`working.${r}`)}{i === cur ? "…" : ""}</span>
          </li>
        ))}
      </ol>
      <div className="elapsed"><span className="ltr">{time}</span> · {t("working.usually")}</div>
      {ed.retried && <p className="hint-line">{t("working.retryNote")}</p>}
      <button className="btn cancel-edit" type="button" onClick={ed.cancel}>{t("working.cancel")}</button>
    </section>
  );
  if (phone) return card;
  return (
    <>
      {card}
      <section className="panel-card sun-tip"><I.Search size={18} /><p>{t("working.waitTip")}</p></section>
    </>
  );
}

function ResultCard({ ed, phone }: { ed: Ed; phone?: boolean }) {
  const { t } = ed, r = ed.result!, other = otherProvider(r.provider);
  const vars = { other: t(`providers.${other}.short`), company: t(`providers.${r.provider}.company`) };
  const otherConnected = !!ed.conns.keys[other];
  return (
    <section className={phone ? "sheet-section" : "panel-card"}>
      {!phone && (
        <div className="card-title">
          <div className="icon-tile accent-soft" aria-hidden="true"><I.Check size={22} /></div>
          <div>
            <h2>{t("result.ready")}</h2>
            <p className="quote">“{ed.instruction.trim()}”</p>
          </div>
        </div>
      )}
      <p className="hint-line checked"><I.Lock size={16} /><span>{t("result.checked")}</span></p>
      {r.job.check === "warn" && (
        <div role="status" className="notice notice-warn"><I.Search size={18} />
          <span><strong>{t("result.warnTitle")}</strong> {t("result.warnBody", vars)}</span>
        </div>
      )}
      <button className="btn btn-primary btn-apply" type="button" onClick={ed.accept}>{t("result.keep")}</button>
      <div className="two-buttons">
        <button className="btn" type="button" onClick={ed.again}>{t("result.again")}</button>
        <button className="btn btn-other" type="button" onClick={() => ed.tryOther(r.provider)}>{t("result.other", vars)}</button>
      </div>
      {!otherConnected && !phone && <p className="hint-line small tight-top">{t("result.otherNote", vars)}</p>}
      <button className="btn btn-quiet discard" type="button" onClick={ed.discard}>{t("result.discard")}</button>
      {!phone && <p className="hint-line small">{t("result.againNote", vars)}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- phone

export function PhoneEditor({ ed }: { ed: Ed }) {
  const { t } = useI18n();
  return (
    <div className="phone-workspace">
      <div className="canvas-area phone-canvas">
        <Canvas ed={ed} />
        <span className="gesture-hint">{ed.result ? t("canvas.hold") : t("canvas.gestures")}</span>
      </div>
      <div className="sheet">
        <div className="sheet-grip" aria-hidden="true" />
        {ed.busy ? <WorkingCards ed={ed} phone /> : ed.result ? (
          <>
            <CompareControl ed={ed} big />
            <ResultCard ed={ed} phone />
          </>
        ) : (
          <>
            <PhoneTools ed={ed} />
            {ed.shape && (
              <div className="phone-fields">
                <ShapeFields ed={ed} phone />
                <button className="btn phone-done" type="button" onClick={() => { ed.selection.commit(); ed.redraw(); }}>{t("context.done")}</button>
              </div>
            )}
            {!ed.shape && ed.tool === "free" && <div className="phone-brush"><BrushSize ed={ed} /></div>}
            <DescribeCard ed={ed} phone />
            <ApplyCard ed={ed} phone />
          </>
        )}
      </div>
    </div>
  );
}

function PhoneTools({ ed }: { ed: Ed }) {
  const { t } = ed, sel = ed.selection;
  const sub = ed.mode === "sub";
  return (
    <div className="phone-tools" role="toolbar" aria-label={t("tools.label")}>
      {TOOLS.map(([id, label, , Icon]) => (
        <button key={id} className="phone-tool" type="button" aria-pressed={ed.tool === id} onClick={() => ed.setTool(id)}>
          <span className="tool-icon"><Icon size={18} /></span>{t(label)}
        </button>
      ))}
      <button className={`phone-tool ${sub ? "mode-subtract" : "mode-add"}`} type="button" aria-pressed={true}
        aria-label={t(sub ? "tools.subtract" : "tools.add")} onClick={() => ed.setMode(sub ? "add" : "sub")}>
        <span className="tool-icon">{sub ? <I.Minus size={18} /> : <I.Plus size={18} />}</span>{t(sub ? "tools.subtract" : "tools.add")}
      </button>
      <button className="phone-tool" type="button" disabled={!sel.canUndo} onClick={() => { sel.undo(); ed.redraw(); }}>
        <span className="tool-icon"><I.Undo size={18} className="flip-rtl" /></span>{t("tools.undo")}
      </button>
    </div>
  );
}
