import { describe, expect, it } from "vitest";
import { DICTS, format } from "./i18n";

const keys = (o: unknown, p = ""): string[] =>
  o && typeof o === "object" && !Array.isArray(o)
    ? Object.entries(o).flatMap(([k, v]) => keys(v, p ? `${p}.${k}` : k))
    : [p];
const placeholders = (s: unknown) => (typeof s === "string" ? [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort() : []);
const at = (d: unknown, k: string) => k.split(".").reduce<unknown>((o, x) => (o as Record<string, unknown>)[x], d);

describe("texts", () => {
  it("Hebrew and English have the same keys", () => {
    expect(keys(DICTS.he).sort()).toEqual(keys(DICTS.en).sort());
  });
  it("both languages use the same placeholders", () => {
    for (const k of keys(DICTS.en)) expect([k, placeholders(at(DICTS.he, k))]).toEqual([k, placeholders(at(DICTS.en, k))]);
  });
  it("no technical words in the UI (brief, hard limit 1)", () => {
    const all = JSON.stringify(DICTS.en).toLowerCase();
    for (const w of ["mask", "crop", "inpaint", "prompt", "token", " api ", "model"]) expect(all).not.toContain(w);
  });
  it("fills placeholders", () => {
    expect(format("Try {other} now", { other: "OpenAI" })).toBe("Try OpenAI now");
    expect(format("keep {x}", {})).toBe("keep {x}");
  });
});
