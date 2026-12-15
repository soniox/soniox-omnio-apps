// Everything the caller has done, kept in this browser (localStorage): the
// claim form, what's on screen, the call's id at Soniox (so the next call
// continues the same conversation) and the transcript. A reload, a dropped
// line or coming back later picks up exactly here. Nothing about the form is
// kept on the server until the claim is filed.
import type { StepId, Values } from "../../shared/form.ts";
import type { Source } from "./form-store.ts";

/** "call": the call screen. "verify": who's filing, before the form. "claim": the claim form. */
export type Layout = "call" | "verify" | "claim";

/** One line of the transcript, as the assistance drawer shows it. */
export interface Line {
  id: string;
  who: "you" | "claire" | "note";
  text: string;
  typed?: boolean;
}

export interface Saved {
  values: Values;
  source: Record<string, Source>;
  claim: string | null;
  /** Fields on file from the verified policy; empty until the caller is verified. */
  locked: string[];
  /** Steps the caller has said are right. */
  confirmed: StepId[];
  layout: Layout;
  step: StepId;
  /** The latest interaction of this conversation: the next call resumes it. */
  interactionId: string | null;
  /** The transcript so far, across every connection of this conversation. */
  transcript: Line[];
}

const KEY = "harbor-mutual-claim-v1";
const MAX_LINES = 400;

export const EMPTY: Saved = {
  values: {},
  source: {},
  claim: null,
  locked: [],
  confirmed: [],
  layout: "call",
  step: "parties",
  interactionId: null,
  transcript: [],
};

export function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    if (!saved || typeof saved !== "object" || typeof saved.values !== "object") {
      return EMPTY;
    }

    return { ...EMPTY, ...saved, transcript: Array.isArray(saved.transcript) ? saved.transcript : [] };
  } catch {
    return EMPTY;
  }
}

export function save(saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...saved, transcript: saved.transcript.slice(-MAX_LINES) }));
  } catch {
    // Storage full or blocked: the call goes on, it just won't survive a reload.
  }
}

