/**
 * The user's AI keys: kept in memory, or in this browser only when they ask for it.
 * Both companies can be connected at once, so "Try the other AI" can run without asking again.
 */
import type { Provider } from "./api";

export type Connections = { active: Provider | null; keys: Partial<Record<Provider, string>>; remember: boolean };
export const NONE: Connections = { active: null, keys: {}, remember: false };
const STORE = "precision-editor.connection";

export const PROVIDER_IDS: Provider[] = ["gemini", "openai", ...(import.meta.env.DEV ? (["demo"] as Provider[]) : [])];

export const PROVIDER_LINKS: Record<Provider, { keys: string; billing: string }> = {
  gemini: { keys: "https://aistudio.google.com/apikey", billing: "https://console.cloud.google.com/billing" },
  openai: { keys: "https://platform.openai.com/api-keys", billing: "https://platform.openai.com/settings/organization/billing" },
  demo: { keys: "", billing: "" },
};

const valid = (p: unknown): p is Provider => typeof p === "string" && (PROVIDER_IDS as string[]).includes(p);

export function loadConnections(): Connections {
  try {
    const c = JSON.parse(localStorage.getItem(STORE) ?? "null");
    if (!c) return NONE;
    // Older format: { provider, key }.
    if (valid(c.provider) && typeof c.key === "string") return { active: c.provider, keys: { [c.provider]: c.key }, remember: true };
    const keys: Connections["keys"] = {};
    for (const [p, k] of Object.entries(c.keys ?? {})) if (valid(p) && typeof k === "string") keys[p] = k;
    const first = Object.keys(keys)[0] as Provider | undefined;
    const saved: unknown = c.active;
    const active: Provider | null = valid(saved) && keys[saved] ? saved : first ?? null;
    return { active, keys, remember: true };
  } catch {
    return NONE;
  }
}

export function saveConnections(c: Connections) {
  try {
    if (c.remember && c.active) localStorage.setItem(STORE, JSON.stringify({ active: c.active, keys: c.keys }));
    else localStorage.removeItem(STORE);
  } catch { /* storage blocked: keys stay in memory only */ }
}

/** The company to suggest for "Try the other AI". Demo only pairs with Gemini during development. */
export function otherProvider(p: Provider | null): Provider {
  return p === "gemini" ? "openai" : "gemini";
}
