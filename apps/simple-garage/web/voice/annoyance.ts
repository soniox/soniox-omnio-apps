// How fed up the guide is, 0 to 10: up when the technician goes against the
// job (a spare off the shelf nobody asked for, a broken part dumped on the
// floor instead of the scrap bin, anything thrown, a wrong fit, a fix undone,
// standing about until the guide has to remind them, ignoring what the guide
// told them: the guide's own call, tool raise_annoyance). Only three things calm
// it: taking a broken part off, putting a broken part in the bin, fetching the
// right spare. Pure; web/index.tsx keeps one per job and gives it to Omnio as
// the app state "annoyance" (moodWords), which sets the guide's tone.
//
// The score moves only on what the guide may know (tests/leaks.test.ts): a part
// is known faulty once found (the glasses' mark, or taken off the car: in hand
// a faulty part is found, mark or no mark).
import { type JobState, originalOf, placeOf } from "../../shared/job.ts";
import { getPart, type PartId } from "../../shared/parts.ts";
import { boxById } from "../../shared/spares.ts";
import type { JobEvent } from "../job-store.ts";

export const MAX_ANNOYANCE = 10;

export type Annoyance = {
  score: number;
  /** The latest changes, newest first: what the technician did and by how much. */
  recent: { delta: number; why: string }[];
  /** What each spare taken off the shelf added (taken unasked, left on the floor): put back, it is taken off again. */
  owed: Record<string, number>;
};

/** What moves the score: the job's events, and the guide having to remind an idle technician (web/index.tsx). */
export type MoodEvent =
  | JobEvent
  | { type: "idle"; seconds: number }
  /** The guide's own call (tool raise_annoyance): the technician ignored or refused what it told them. */
  | { type: "ignored"; why: string; severity: "minor" | "major" };

export const calm = (): Annoyance => ({ score: 0, recent: [], owed: {} });

/** The faults the glasses have marked and not yet fixed. */
const marked = (state: JobState): PartId[] => state.found.filter((id) => state.faults.includes(id) && !state.fixed.includes(id));
/** Known broken: marked, or fixed (a fault's original). */
const knownBroken = (state: JobState, id: PartId) => state.found.includes(id) && state.faults.includes(id);
const name = (id: PartId) => getPart(id).name;
/** The marked faults a spare fits. */
const fitsMarked = (state: JobState, item: string) => {
  const number = boxById(item)?.partNumber;
  return marked(state).filter((id) => getPart(id).serial === number);
};

/** How much an event moves the score, and why; null when it does not. */
export function judge(event: MoodEvent): { delta: number; why: string } | null {
  switch (event.type) {
    case "idle":
      return { delta: 1, why: `stood about for ${event.seconds} s and had to be reminded` };
    case "ignored":
      return { delta: event.severity === "major" ? 2 : 1, why: `ignored you: ${event.why}` };
    case "found":
      return null;
    case "picked": {
      const { item, from, partId, state } = event;
      const own = originalOf(item);
      if (own) {
        if (from !== "car") return null;
        if (marked(state).includes(own)) return { delta: -1, why: `pulled the broken ${name(own)}` };
        return { delta: 1, why: `pulled the ${name(own)}, a good part` };
      }
      if (from === "car") {
        if (partId && state.faults.includes(partId)) return { delta: 2, why: `pulled the new spare back off the ${name(partId)}, undoing the fix` };
        return null;
      }
      const fits = fitsMarked(state, item);
      if (fits.length) return { delta: -1, why: `fetched the right spare for the ${name(fits[0])}` };
      if (from === "floor") return null;
      return { delta: 1.5, why: "took a spare off the shelf nobody asked for" };
    }
    case "landed": {
      // a throw counts when it hits the floor (once per item: the floor flag), with the urgent event
      if (!event.thrown) return null;
      const own = originalOf(event.item);
      if (own) return knownBroken(event.state, own) ? { delta: 2, why: `threw the broken ${name(own)} on the floor instead of into the scrap bin` } : { delta: 2, why: `threw the ${name(own)} on the floor` };
      return { delta: 2, why: "threw a brand-new spare on the floor" };
    }
    case "dropped": {
      const { item, thrown, state } = event;
      if (thrown) return null; // counted when it lands
      const own = originalOf(item);
      if (own) return knownBroken(state, own) ? { delta: 1.5, why: `dumped the broken ${name(own)} on the floor instead of in the scrap bin` } : null;
      // the right spare put down to get the broken part off first: fair enough
      if (fitsMarked(state, item).some((id) => placeOf(state, id).holds !== "nothing")) return null;
      return { delta: 0.5, why: "left a spare lying on the floor instead of back in its place" };
    }
    case "fitted": {
      // a fit does not calm it: only a broken part off, binned, or the right spare fetched does
      const { item, partId, fixedNow } = event;
      if (fixedNow || originalOf(item) === partId) return null;
      return { delta: 1, why: `bolted a spare onto the ${name(partId)}, which fixes nothing` };
    }
    case "refused":
      return event.refusal.code === "wrong_part" || event.refusal.code === "not_its_place"
        ? { delta: 2, why: `tried to fit the wrong part to the ${name(event.partId)}` }
        : { delta: 1, why: `tried to fit something where the ${name(event.partId)} still is` };
    case "binned":
      if (knownBroken(event.state, event.partId)) return { delta: -1, why: `binned the broken ${name(event.partId)}, as it should be` };
      return null;
    case "bin_refused": {
      if (event.code === "spare") return { delta: 2, why: "tried to put a brand-new spare in the scrap bin" };
      const own = originalOf(event.item);
      if (event.code === "not_broken" && own) return { delta: 1, why: `tried to bin the ${name(own)}, a good part` };
      return null;
    }
    case "returned":
    case "reset":
      return null;
  }
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The score after an event: a new job starts calm. */
export function annoyanceStep(before: Annoyance, event: MoodEvent): Annoyance {
  if (event.type === "reset") return calm();
  let owed = before.owed;
  let j = judge(event);
  if (event.type === "returned") {
    // back on the shelf: what taking it (and leaving it about) added comes off again, the same amount
    const back = owed[event.item] ?? 0;
    owed = { ...owed };
    delete owed[event.item];
    j = back > 0 ? { delta: -back, why: "put the spare back on the shelf" } : null;
  } else if (j && j.delta > 0 && ((event.type === "picked" && event.from === "shelf") || event.type === "dropped") && !originalOf(event.item)) {
    // a spare taken off the shelf unasked, or left lying about (a throw, or a fix undone, is not refunded)
    owed = { ...owed, [event.item]: round((owed[event.item] ?? 0) + j.delta) };
  }
  if (!j) return owed === before.owed ? before : { ...before, owed };
  const score = round(Math.min(MAX_ANNOYANCE, Math.max(0, before.score + j.delta)));
  return { score, recent: [j, ...before.recent].slice(0, 3), owed };
}

export type Level = { name: string; tone: string };

export function level(score: number): Level {
  if (score < 2) return { name: "calm", tone: "gruff but easy-going" };
  if (score < 4) return { name: "irritated", tone: "a dry dig now and then" };
  if (score < 6) return { name: "annoyed", tone: "short and sharp, a sarcastic dig at what they just did" };
  if (score < 8) return { name: "fed up", tone: "curt, sighing, sarcastic, bringing up their mistakes" };
  return { name: "fuming", tone: "barely holding it together: exasperated, clipped, theatrical sighs" };
}

/** The app state "annoyance" for Omnio: the score, the tone it sets, and what moved it lately. */
export function moodWords(a: Annoyance): string {
  const l = level(a.score);
  const recent = a.recent.map((r) => `${r.delta > 0 ? "+" : ""}${r.delta} ${r.why}`).join("; ");
  return `Your annoyance: ${a.score}/${MAX_ANNOYANCE}, ${l.name}. Tone: ${l.tone}; still guiding, never insulting; never the same line or dig twice, new words every time.${recent ? ` Lately (newest first): ${recent}.` : " Nothing has gone wrong yet."}`;
}
