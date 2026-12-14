/** Server error codes -> the design's messages and next steps (design/prototype/messages.html). */
import type { Provider } from "./api";

export type FailureKind = "noCredit" | "limit" | "refused" | "tooSlow" | "aiProblem" | "unusable" | "tooMany" | "ours" | "offline";
export type Action = "billing" | "again" | "other" | "describe" | "area";
export type Failure = { kind: FailureKind; provider: Provider };

const BY_CODE: Record<string, FailureKind> = {
  no_billing: "noCredit",
  quota_exceeded: "limit",
  provider_refused: "refused",
  provider_timeout: "tooSlow",
  provider_error: "aiProblem",
  edit_rejected: "unusable",
  rate_limited: "tooMany",
  busy: "tooMany",
  offline: "offline",
};

export const kindFor = (code: string): FailureKind => BY_CODE[code] ?? "ours";

export const ACTIONS: Record<FailureKind, Action[]> = {
  noCredit: ["billing", "again"],
  limit: ["again", "other"],
  refused: ["describe"],
  tooSlow: ["again"],
  aiProblem: ["again", "other"],
  unusable: ["area"],
  tooMany: ["again"],
  ours: ["again"],
  offline: ["again"],
};
