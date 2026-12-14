/** Start screen (design: start*.html): headline, steps, drop zone, trust lines, and a live before/after card. */
import { useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { OpenProblem } from "../imageio";
import * as I from "./Icons";
import before from "../assets/photos/still-life.jpg";
import after from "../assets/photos/still-life-v1.jpg";

type Props = { opening: string | null; problem: OpenProblem | null; onFile(f: File): void };

export function StartScreen({ opening, problem, onFile }: Props) {
  const { t } = useI18n();
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const err = problem ? t.raw<[string, string]>(`start.errors.${problem}`) : null;

  return (
    <main className={`start ${over ? "dragging" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}>
      <div className="start-text">
        <div className="start-intro">
          <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t("start.eyebrow")}</span>
          <h1>{t("start.h1a")}<br />{t("start.h1b")}<span className="exactly">{t("start.h1c")}</span>{t("start.h1d")}</h1>
          <p className="start-sub">{t("start.sub")}</p>
        </div>
        <ol className="step-chips">
          <li className="step-chip"><span className="step-badge badge-teal">1</span>{t("start.step1")}</li>
          <li className="step-chip"><span className="step-badge badge-violet">2</span>{t("start.step2")}</li>
          <li className="step-chip"><span className="step-badge badge-coral">3</span>{t("start.step3")}</li>
        </ol>

        {err && (
          <div className="notice notice-error" role="alert"><I.Alert size={18} /><span><strong>{err[0]}</strong> {err[1]}</span></div>
        )}
        <section className={`drop-zone ${over ? "over" : ""} ${err ? "short" : ""}`} aria-label={t("start.choose")}>
          {opening ? (
            <div className="opening" role="status">
              <div className="drop-title">{t("start.opening")}</div>
              <div className="opening-file">{t("start.openingFile", { file: opening })}</div>
              <div className="progress-track"><div className="progress-run" /></div>
              <div className="drop-limits">{t("start.bigPhotos")}</div>
            </div>
          ) : (
            <>
              <div className="icon-tile accent-soft" aria-hidden="true"><I.Image size={24} /></div>
              <div className="drop-title">{over ? t("start.release") : t("start.drop")}</div>
              <button className="btn btn-primary" type="button" onClick={() => input.current?.click()}>{t("start.choose")}</button>
              <div className="drop-limits">{t("start.limits")}</div>
            </>
          )}
          <input ref={input} type="file" accept="image/jpeg,image/png" hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
        </section>

        <div className="trust">
          <span><I.Lock size={16} style={{ color: "var(--accent-text)" }} />{t("start.trust1")}</span>
          <span><I.Coin size={16} style={{ color: "var(--coral-text)" }} />{t("start.trust2")}</span>
        </div>
      </div>
      <Showcase />
    </main>
  );
}

/** The sample before/after, with a divider you can drag (or move with the arrow keys). */
function Showcase() {
  const { t, dir } = useI18n();
  const [split, setSplit] = useState(0.5); // share of the width showing "before", from the start side
  const box = useRef<HTMLDivElement>(null);
  const fromPointer = (x: number) => {
    const r = box.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (x - r.left) / r.width));
    setSplit(dir === "rtl" ? 1 - f : f);
  };
  const left = dir === "rtl" ? 1 - split : split; // divider position from the left
  return (
    <figure className="showcase">
      <div className="deco-coral" aria-hidden="true" />
      <div className="deco-violet" aria-hidden="true" />
      <div className="deco-sun" aria-hidden="true" />
      <div className="showcase-card">
        <div className="showcase-photo" ref={box}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e.clientX); }}
          onPointerMove={(e) => { if (e.buttons) fromPointer(e.clientX); }}>
          <img src={after} alt={t("start.altAfter")} draggable={false} />
          <img src={before} alt={t("start.altBefore")} draggable={false} className="showcase-before"
            style={{ clipPath: dir === "rtl" ? `inset(0 0 0 ${left * 100}%)` : `inset(0 ${(1 - left) * 100}% 0 0)` }} />
          <svg className="showcase-sel" viewBox="0 0 2400 1600" aria-hidden="true">
            <rect x="845" y="640" width="610" height="655" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeDasharray="7 6" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="showcase-line" style={{ left: `calc(${left * 100}% - 1px)` }} aria-hidden="true" />
          <div className="showcase-knob" role="slider" tabIndex={0} aria-label={t("start.sliderAria")}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split * 100)}
            style={{ left: `calc(${left * 100}% - 18px)` }}
            onKeyDown={(e) => {
              const d = (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0) * (dir === "rtl" ? -1 : 1) * (e.shiftKey ? 0.2 : 0.05);
              if (d) { e.preventDefault(); setSplit((s) => Math.min(1, Math.max(0, s + d))); }
            }}><I.Arrows size={16} /></div>
          <span className="photo-label at-start">{t("start.before")}</span>
          <span className="photo-label at-end" data-tone="accent">{t("start.after")}</span>
        </div>
      </div>
      <figcaption>
        <span className="showcase-quote">“{t("start.example")}”</span>
        <span className="showcase-caption">{t("start.caption")}</span>
      </figcaption>
    </figure>
  );
}
