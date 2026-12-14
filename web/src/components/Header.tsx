/** App header: brand, photo name, language, open another photo, AI status, shortcuts (design: components.md). */
import { useEffect, useRef, useState } from "react";
import type { Provider } from "../api";
import type { Version } from "../App";
import { type Connections, PROVIDER_IDS } from "../connection";
import { useI18n } from "../i18n";
import { LangSwitch, LangToggle } from "./Common";
import * as I from "./Icons";

type Props = {
  phone: boolean;
  file: { name: string; W: number; H: number } | null;
  notDownloaded: number;
  conns: Connections;
  busy: boolean;
  onOpen(f: File): void;
  onShortcuts(): void;
  onConnect(p?: Provider): void;
  onUse(p: Provider): void;
  onDisconnect(p: Provider): void;
  phoneMenu: null | { versions: Version[]; current: number; busy: boolean; pick(i: number): void; save(): void };
};

export function Header(p: Props) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const picker = (
    <input ref={input} type="file" accept="image/jpeg,image/png" hidden
      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) p.onOpen(f); }} />
  );
  const unsaved = p.notDownloaded === 1 ? t("header.notDownloadedOne") : t("header.notDownloaded", { n: p.notDownloaded });

  if (p.phone) {
    return (
      <header className="app-header phone-header">
        <span className="brand"><span className="sr-only">Pixi</span><I.Logo size={30} /></span>
        <span className="file-name phone-file">{p.file ? p.file.name : "Pixi"}</span>
        <span className="grow" />
        <LangToggle />
        <AiStatus {...p} short />
        {p.phoneMenu && (
          <Menu label={t("header.more")} buttonClass="phone-more" icon={<I.More size={20} />}>
            {(close) => (
              <>
                <div className="menu-title">{t("versions.title")}</div>
                {p.phoneMenu!.versions.map((v, i) => (
                  <button key={i} type="button" role="menuitem" className="menu-item" aria-current={i === p.phoneMenu!.current}
                    disabled={p.phoneMenu!.busy} onClick={() => { p.phoneMenu!.pick(i); close(); }}>
                    <img className="version-thumb" src={v.thumb} alt="" />
                    <span className="menu-item-text">{i === 0 ? t("versions.original") : `${i}. ${v.label}`}</span>
                  </button>
                ))}
                <div className="menu-sep" />
                <button type="button" role="menuitem" className="menu-item" disabled={p.phoneMenu!.current === 0 || p.phoneMenu!.busy}
                  onClick={() => { p.phoneMenu!.save(); close(); }}><I.Download size={18} />{t("versions.download")}</button>
                <button type="button" role="menuitem" className="menu-item" disabled={p.busy}
                  onClick={() => { close(); input.current?.click(); }}><I.Image size={18} />{t("header.openAnother")}</button>
              </>
            )}
          </Menu>
        )}
        {picker}
      </header>
    );
  }

  return (
    <header className="app-header">
      <div className="brand"><I.Logo /><span className="brand-name" lang="en">Pixi</span></div>
      {p.file && (
        <>
          <div className="header-divider" aria-hidden="true" />
          <div className="file-info">
            <span className="file-name">{p.file.name}</span>
            <span className="file-meta"><span className="ltr">{p.file.W} × {p.file.H}</span>{p.notDownloaded > 0 && <> · {unsaved}</>}</span>
          </div>
        </>
      )}
      <span className="grow" />
      <LangSwitch />
      {p.file && <button className="btn btn-small" type="button" disabled={p.busy} onClick={() => input.current?.click()}>{t("header.openAnother")}</button>}
      <AiStatus {...p} />
      {p.file && (
        <button className="icon-button" type="button" aria-label={t("header.shortcuts")} title={t("header.shortcuts")} onClick={p.onShortcuts}><I.Keyboard /></button>
      )}
      {picker}
    </header>
  );
}

function AiStatus(p: Props & { short?: boolean }) {
  const { t } = useI18n();
  const name = (q: Provider) => t(`providers.${q}.${p.short ? "short" : "name"}`);
  const full = (q: Provider) => t(`providers.${q}.name`);
  if (!p.conns.active) {
    return (
      <button className={`btn btn-small connect-button ${p.short ? "phone-pill" : ""}`} type="button" onClick={() => p.onConnect("gemini")}>
        <I.Link size={16} />{t("header.connect")}
      </button>
    );
  }
  const active = p.conns.active;
  return (
    <Menu label={t("header.aiStatus", { ai: full(active) })} buttonClass={`ai-status ${p.short ? "phone-pill" : ""}`}
      icon={<><span className="ai-dot" aria-hidden="true" />{name(active)}{!p.short && <I.Chevron size={16} />}</>}>
      {(close) => (
        <>
          {PROVIDER_IDS.filter((q) => q !== active).map((q) => p.conns.keys[q] ? (
            <button key={q} type="button" role="menuitem" className="menu-item" onClick={() => { p.onUse(q); close(); }}>{t("aiMenu.use", { ai: full(q) })}</button>
          ) : (
            <button key={q} type="button" role="menuitem" className="menu-item" onClick={() => { p.onConnect(q); close(); }}><I.Link size={16} />{t("aiMenu.connectOther", { ai: full(q) })}</button>
          ))}
          <button type="button" role="menuitem" className="menu-item" onClick={() => { p.onConnect(active); close(); }}>{t("aiMenu.change", { ai: full(active) })}</button>
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item danger" onClick={() => { p.onDisconnect(active); close(); }}>{t("aiMenu.disconnect", { ai: full(active) })}</button>
        </>
      )}
    </Menu>
  );
}

/** A button with a small popup menu. Esc or a click outside closes it. */
function Menu({ label, buttonClass, icon, children }: { label: string; buttonClass: string; icon: React.ReactNode; children(close: () => void): React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>("[role=menuitem]:not([disabled])")?.focus();
    const out = (e: PointerEvent) => { if (!box.current?.parentElement?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); btn.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = [...box.current!.querySelectorAll<HTMLElement>("[role=menuitem]:not([disabled])")];
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    addEventListener("pointerdown", out);
    addEventListener("keydown", key);
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="menu-wrap">
      <button ref={btn} type="button" className={buttonClass} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{icon}</button>
      {open && <div ref={box} className="menu" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  );
}
