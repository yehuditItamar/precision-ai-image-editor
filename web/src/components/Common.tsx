/** Shared pieces: the language switch, a modal with a focus trap, and the two small dialogs. */
import { useEffect, useRef, type ReactNode } from "react";
import { type Lang, useI18n } from "../i18n";
import * as I from "./Icons";

export function LangSwitch() {
  const { t, lang, setLang } = useI18n();
  return (
    <div className="lang-switch" role="group" aria-label={t("lang.label")}>
      {(["he", "en"] as Lang[]).map((l) => (
        <button key={l} className="lang-option" type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{t(`lang.${l}`)}</button>
      ))}
    </div>
  );
}

/** One button that shows the other language (phones). */
export function LangToggle() {
  const { t, lang, setLang } = useI18n();
  return (
    <button className="phone-lang" type="button" lang={lang === "he" ? "en" : "he"} aria-label={t("lang.switchAria")}
      onClick={() => setLang(lang === "he" ? "en" : "he")}>{t("lang.switchShort")}</button>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select, [tabindex]:not([tabindex="-1"])';

/** Modal: focus moves in, Tab stays inside, Esc closes, focus returns to the opener. */
export function Modal({ children, onClose, labelledBy, describedBy, alert, className, initialFocus }: {
  children: ReactNode; onClose(): void; labelledBy: string; describedBy?: string; alert?: boolean; className?: string; initialFocus?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = box.current!;
    (el.querySelector<HTMLElement>(initialFocus ?? FOCUSABLE) ?? el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== "Tab") return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    addEventListener("keydown", key, true);
    return () => { removeEventListener("keydown", key, true); opener?.focus?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal ${className ?? ""}`} role={alert ? "alertdialog" : "dialog"} aria-modal="true"
        aria-labelledby={labelledBy} aria-describedby={describedBy} tabIndex={-1}>
        {children}
      </div>
    </div>
  );
}

export function LeaveDialog({ file, edits, onCancel, onOpen, onDownloadThenOpen }: {
  file: string; edits: number; onCancel(): void; onOpen(): void; onDownloadThenOpen(): void;
}) {
  const { t } = useI18n();
  return (
    <Modal onClose={onCancel} labelledBy="leaveTitle" describedBy="leaveBody" alert className="leave-dialog">
      <div className="icon-tile sun" aria-hidden="true"><I.Download size={24} /></div>
      <h1 id="leaveTitle">{t("leave.title")}</h1>
      <p id="leaveBody">{edits === 1 ? t("leave.bodyOne", { file }) : t("leave.body", { n: edits, file })}</p>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>{t("leave.cancel")}</button>
        <button className="btn" type="button" onClick={onOpen}>{t("leave.openNoSave")}</button>
        <button className="btn btn-primary" type="button" onClick={onDownloadThenOpen}>{t("leave.downloadThenOpen")}</button>
      </div>
    </Modal>
  );
}

export function ShortcutsDialog({ onClose }: { onClose(): void }) {
  const { t } = useI18n();
  const rows = t.raw<[string, string][]>("shortcuts.rows");
  return (
    <Modal onClose={onClose} labelledBy="shortcutsTitle" className="shortcuts-dialog">
      <div className="dialog-head">
        <h1 id="shortcutsTitle">{t("shortcuts.title")}</h1>
        <button className="icon-button" type="button" aria-label={t("shortcuts.close")} onClick={onClose}><I.Close /></button>
      </div>
      <table className="shortcut-table">
        <tbody>
          {rows.map(([k, what]) => (
            <tr key={k}><th scope="row"><span className="ltr">{k.split(" / ").map((p, i) => <span key={i}>{i > 0 && " / "}<kbd>{p}</kbd></span>)}</span></th><td>{what}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="hint-line">{t("shortcuts.note")}</p>
    </Modal>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd>{children}</kbd>;
}
