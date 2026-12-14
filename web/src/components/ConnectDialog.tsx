/** "Connect your AI": choose a company, get a key, paste and test it (design: connect-*.html). */
import { useState } from "react";
import { type Provider, testKey } from "../api";
import { type Connections, PROVIDER_IDS, PROVIDER_LINKS } from "../connection";
import { useI18n } from "../i18n";
import { LangSwitch, Modal } from "./Common";
import * as I from "./Icons";

type Props = {
  conns: Connections;
  initial: Provider;
  rejected: boolean; // opened because an edit said the key was not accepted
  applyAfter: boolean; // the primary button says "Connect and apply"
  onConnect(provider: Provider, key: string, remember: boolean): void;
  onClose(): void;
};

type Test = { state: "idle" | "testing" | "ok" | "bad"; key?: string };

const TILE: Record<Provider, { letter: string; tone: string }> = {
  gemini: { letter: "G", tone: "teal" },
  openai: { letter: "O", tone: "violet" },
  demo: { letter: "D", tone: "sun" },
};

export function ConnectDialog({ conns, initial, rejected, applyAfter, onConnect, onClose }: Props) {
  const { t, lang } = useI18n();
  const [provider, setProvider] = useState<Provider>(initial);
  const [key, setKey] = useState(conns.keys[initial] ?? "");
  const [shown, setShown] = useState(false);
  const [remember, setRemember] = useState(conns.remember);
  const [test, setTest] = useState<Test>(rejected ? { state: "bad", key: conns.keys[initial] } : { state: "idle" });
  const info = (p: Provider) => t.raw<{ name: string; company: string; product: string; site: string }>(`providers.${p}`);
  const pi = info(provider);
  const trimmed = key.trim();
  const ok = test.state === "ok" && test.key === trimmed;

  const choose = (p: Provider) => { setProvider(p); setKey(conns.keys[p] ?? ""); setTest({ state: "idle" }); };
  const check = async () => {
    setTest({ state: "testing", key: trimmed });
    try {
      await testKey(provider, trimmed);
      setTest({ state: "ok", key: trimmed });
    } catch {
      setTest({ state: "bad", key: trimmed });
    }
  };
  const steps = provider === "gemini" ? ["g2", "g3"] : provider === "openai" ? ["o2", "o3"] : ["d2", "d3"];
  const letters = lang === "he" ? ["א", "ב", "ג"] : ["a", "b", "c"];

  return (
    <Modal onClose={onClose} labelledBy="connectTitle" className="connect-dialog" initialFocus="#aiKey">
      <div className="connect-head">
        <div className="deco deco-circle" aria-hidden="true" />
        <div className="deco deco-square" aria-hidden="true" />
        <div className="icon-tile accent big" aria-hidden="true"><I.Link size={26} /></div>
        <div className="connect-title">
          <h1 id="connectTitle">{t("connect.title")}</h1>
          <p>{t("connect.lead")}</p>
        </div>
        <div className="connect-head-tools">
          <LangSwitch />
          <button className="icon-button" type="button" aria-label={t("connect.close")} onClick={onClose}><I.Close /></button>
        </div>
      </div>

      <div className="connect-body">
        <div className="connect-col">
          <fieldset className="provider-set">
            <legend className="step-title"><span className="step-badge badge-teal">1</span>{t("connect.choose")}</legend>
            {PROVIDER_IDS.map((p) => (
              <label key={p} className="provider-option" data-checked={p === provider}>
                <input type="radio" name="provider" checked={p === provider} onChange={() => choose(p)} />
                <span className={`provider-tile tone-${TILE[p].tone}`} aria-hidden="true">{TILE[p].letter}</span>
                <span className="provider-text">
                  <span className="provider-name">{info(p).name}{p === "gemini" && <span className="recommended">{t("connect.recommended")}</span>}</span>
                  <span className="provider-why">{t(`connect.${{ gemini: "geminiWhy", openai: "openaiWhy", demo: "demoWhy" }[p]}`)}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="connect-steps">
            <div className="step-title"><span className="step-badge badge-violet">2</span>{t("connect.getKey", { company: pi.company })}</div>
            <ol>
              <li className="connect-step"><span className="connect-letter">{letters[0]}</span>
                {provider === "demo" ? <span>{t("connect.d1")}</span>
                  : <span>{t("connect.signIn")}<a href={PROVIDER_LINKS[provider].keys} target="_blank" rel="noreferrer noopener">{pi.site} ↗</a></span>}
              </li>
              {steps.map((s, i) => (
                <li key={s} className="connect-step"><span className="connect-letter">{letters[i + 1]}</span><span>{t(`connect.${s}`)}</span></li>
              ))}
            </ol>
          </div>
          {provider !== "demo" && (
            <div className="notice notice-warn">
              <I.Info size={18} />
              <span><strong>{t("connect.subscription", { product: pi.product })}</strong> {t("connect.separate")}</span>
            </div>
          )}
        </div>

        <div className="connect-col">
          <div className="key-field">
            <label htmlFor="aiKey" className="step-title"><span className="step-badge badge-coral">3</span>{t("connect.paste")}</label>
            <div className="key-row">
              <input id="aiKey" type={shown ? "text" : "password"} autoComplete="off" spellCheck={false} dir="ltr"
                value={key} placeholder={t("connect.pastePh")}
                onChange={(e) => { setKey(e.target.value); if (test.state !== "testing") setTest({ state: "idle" }); }}
                onKeyDown={(e) => { if (e.key === "Enter" && trimmed && test.state !== "testing") check(); }} />
              <button className="btn key-show" type="button" aria-pressed={shown} onClick={() => setShown((s) => !s)}>{shown ? t("connect.hide") : t("connect.show")}</button>
            </div>
          </div>
          <button className="btn test-button" type="button" disabled={!trimmed || test.state === "testing"} onClick={check}>
            {test.state === "testing" ? t("connect.testing") : t("connect.test")}
          </button>
          <div role="status" className="test-result">
            {test.state === "ok" && (
              <div className="notice notice-ok"><I.CheckCircle size={18} /><span><strong>{t("connect.okTitle")}</strong> {t("connect.okBody")}</span></div>
            )}
            {test.state === "bad" && (
              <div className="notice notice-error"><I.Alert size={18} /><span><strong>{t("connect.badTitle")}</strong> {t("connect.badBody", { company: pi.company })}</span></div>
            )}
          </div>
          <label className="remember">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span><span className="remember-title">{t("connect.remember")}</span><span className="remember-note">{t("connect.rememberNote")}</span></span>
          </label>
          <p className="hint-line privacy"><I.Lock size={16} /><span>{t("connect.privacy")}</span></p>
        </div>
      </div>

      <div className="connect-foot">
        {!ok && <span className="foot-reason" id="connectReason">{t("connect.testFirst")}</span>}
        <button className="btn" type="button" onClick={onClose}>{t("connect.cancel")}</button>
        <button className="btn btn-primary" type="button" aria-disabled={!ok} aria-describedby={ok ? undefined : "connectReason"}
          onClick={() => ok && onConnect(provider, trimmed, remember)}>
          {applyAfter ? t("connect.connectApply") : t("connect.connect")}
        </button>
      </div>
    </Modal>
  );
}
