/** Client for the edit service (server/README.md). */

export type Provider = "gemini" | "openai" | "demo";

export type JobView = {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  stage: string;
  message: string;
  check?: "ok" | "warn";
  hint?: string | null;
  result_url?: string;
  error?: { code: string; message: string };
};

export class ApiError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetch(input, { ...init, cache: "no-store" });
  } catch {
    throw new ApiError("offline", "Can't reach the editor service. Check your connection and try again.");
  }
  if (r.ok) return (r.headers.get("content-type") ?? "").includes("json") ? r.json() : (r.blob() as Promise<T>);
  let body: { error?: { code: string; message: string } } = {};
  try { body = await r.json(); } catch { /* not JSON */ }
  throw new ApiError(body.error?.code ?? "internal", body.error?.message ?? "Something went wrong. Please try again.");
}

export function startEdit(image: Blob, selection: Blob, instruction: string, provider: Provider, key: string) {
  const f = new FormData();
  f.append("image", image, "photo");
  f.append("selection", selection, "selection.png");
  f.append("instruction", instruction);
  f.append("provider", provider);
  return call<JobView>("/api/edits", { method: "POST", body: f, headers: { "X-Provider-Key": key } });
}

export const getEdit = (id: string) => call<JobView>(`/api/edits/${encodeURIComponent(id)}`);
export const getResult = (url: string) => call<Blob>(url);
export const forgetEdit = (id: string) =>
  fetch(`/api/edits/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);

export function testKey(provider: Provider, key: string) {
  const f = new FormData();
  f.append("provider", provider);
  return call<{ ok: boolean; message: string }>("/api/keys/test", { method: "POST", body: f, headers: { "X-Provider-Key": key } });
}
