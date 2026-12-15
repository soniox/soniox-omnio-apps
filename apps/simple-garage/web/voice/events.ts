// What the guide is told without asking, and when. Pure: every call carries
// `now` (ms); tested in tests/voice-events.test.ts.
//
// The guide knows the complaints and what the technician says and does; which
// part is faulty only once the glasses have marked it (found by sight, or named
// by the technician), never before (tests/leaks.test.ts). It is told only
// these (and Reset):
//  - something picked up (describeJobEvent, a system event): a part taken off
//    the car (a marked fault as such, with where its spare is; any other part
//    the same faulty or sound), a spare taken (the right one for a marked fault
//    or not);
//  - a fit: a spare fitted to a fault (the progress and the next step), the last
//    (a job well done), or refused (what to do instead);
//  - a fault marked by the glasses (by sight, or confirming a part the
//    technician named): acknowledge it, where its spare is, the next step;
//  - a throw (urgent), the idle reminder;
//  - Reset (user event), with the new complaints and where to start.
// Not told: what the technician looks at, how they move, something put down:
// those are state (web/index.tsx sets "focus",
// "position" and "job", which Omnio reads at its next turn without speaking).
// MotionPolicy decides the HUD's motion events; EventPolicy.tick is kept for the
// leak checks of the focus words.
// Gaze events keep at least MIN_GAP_MS apart; a focus that has to wait is
// re-evaluated later, so only the latest one goes out. The same content is
// never sent twice in a row.
import { duration, emptyPlaces, FLOOR_LIMIT, itemWords, jobCard, type JobState, originalOf, placeOf, progress, toClear } from "../../shared/job.ts";
import { getPart, kindOf, type PartId, WHERE_TO_LOOK } from "../../shared/parts.ts";
import { boxById } from "../../shared/spares.ts";
import { cleanupWords, pendingCleanup, spareWhere } from "./tools.ts";
import type { EventSource } from "../../../../shared/protocol.ts";
import type { CrouchEvent, WalkEvent } from "../hud/core.ts";
import type { JobEvent } from "../job-store.ts";
import { type FocusView, standingAt } from "./look.ts";

export const DWELL_MS = 1200;
export const MIN_GAP_MS = 2500;

/** `urgent`: sent at once, even while the guide speaks, and allowed to interrupt the technician (a throw). */
/** What makes two events the same kind for the guide: what happened and to which part (or which spare). */
function repeatKey(event: JobEvent): string {
  const what = "partId" in event && event.partId ? event.partId : "item" in event ? event.item : "";
  return `${event.type}:${"from" in event ? event.from : ""}:${what}`;
}

/** A new way to say it, for the same thing done again (EventPolicy.job): in turn, never the same twice running. */
export const FRESH_ANGLES = [
  "say it a new way, with a sarcastic dig",
  "this time a weary sigh and a comparison from the trade",
  "this time mock-polite, dripping with it",
  "this time blunt, three or four words",
  "this time a dark joke about the customer or the boss",
  "this time a rhetorical jab at their training",
];

/** After the first throw, the share of throws the guide reacts to aloud. */
export const THROW_REMARK_CHANCE = 0.5;

export type OutEvent = { source: EventSource; content: string; urgent?: boolean };

/** What is in focus, in words: a part by name ("It is fixed." once fixed), a spare by its look and place; never a read. Also the "focus" state. */
export function focusWords(focus: NonNullable<FocusView>): string {
  return focus.kind === "part" ? `the ${focus.name} (${focus.partId})${focus.fixed ? ". It is fixed" : ""}` : `${focus.words} (${focus.boxId})`;
}

export class EventPolicy {
  private candidate: string | null = null;
  private candidateSince = 0;
  /** The focus the assistant was last told about (a part id or "box:<id>"). */
  private toldFocus: string | null = null;
  private lastGazeEventAt = -Infinity;
  /** The last content sent per source: the same fact is never sent twice in a row. */
  private lastContent = new Map<EventSource, string>();
  /** Items on the floor at the last job event. */
  private floorCount = 0;
  /** Things thrown on this job. */
  private throws = 0;
  /** How often each kind of reply-worthy event came (repeatKey). */
  private repeats = new Map<string, number>();
  /** When the guide was last asked to remind them of the clean-up (cleanupReminder). */
  private lastCleanupAt = -Infinity;

  constructor(
    private readonly dwellMs = DWELL_MS,
    private readonly minGapMs = MIN_GAP_MS,
    /** For the throws the guide remarks on (tests pass their own). */
    private readonly random: () => number = Math.random,
  ) {}

  private out(events: OutEvent[], source: EventSource, content: string) {
    if (this.lastContent.get(source) === content) return;
    this.lastContent.set(source, content);
    events.push({ source, content });
  }

  /** Call often (every frame or at a few Hz) with what is in focus now. */
  tick(now: number, focus: FocusView): OutEvent[] {
    const key = focus ? (focus.kind === "part" ? focus.partId : `box:${focus.boxId}`) : null;
    if (key !== this.candidate) {
      this.candidate = key;
      this.candidateSince = now;
    }
    const events: OutEvent[] = [];
    if (!focus || !key || now - this.candidateSince < this.dwellMs) return events;
    if (now - this.lastGazeEventAt < this.minGapMs) return events;

    if (this.toldFocus !== key) {
      const content = `The technician is looking at ${focusWords(focus)}.`;
      this.out(events, "user", content);
      this.toldFocus = key;
    }
    if (events.length) this.lastGazeEventAt = now;
    return events;
  }

  /** Something happened to the job (the technician's hands). */
  job(now: number, event: JobEvent): OutEvent[] {
    const events: OutEvent[] = [];
    const told = describeJobEvent(event);
    // Busy with something else while a broken part waits for the bin or things lie about: now and then the guide
    // is asked to remind them, with whatever it is told (a pick or a fit), at most every CLEANUP_REMIND_MS.
    if (told && !told.urgent && !mentionsCleanup(told.content) && this.cleanupDue(now, event.state)) {
      this.lastCleanupAt = now;
      told.content = `${told.content.endsWith(NO_REPLY) ? told.content.slice(0, -NO_REPLY.length).trimEnd() : told.content} Also remind them, in passing and in your own words, that they still have to clean up: ${cleanupWords(event.state, true)}.`;
    }
    if (told) {
      if (!told.urgent && !told.content.endsWith(NO_REPLY)) {
        // the same kind of thing again (the same part off, the same wrong spare): a fresh angle each time, so the
        // guide never says the same line twice; never a count
        const key = repeatKey(event);
        const n = (this.repeats.get(key) ?? 0) + 1;
        this.repeats.set(key, n);
        if (n > 1) told.content += ` They did this before: ${FRESH_ANGLES[(n - 2) % FRESH_ANGLES.length]}; not a word of what you said last time, and no count.`;
      }
      if (told.urgent) {
        // the first throw always gets a reaction, later ones only now and then (THROW_REMARK_CHANCE): a guide
        // that comments on every toss is a nag. Every one raises the annoyance all the same (state).
        this.throws++;
        if (this.throws === 1 || this.random() < THROW_REMARK_CHANCE) events.push(told);
      }
      else this.out(events, told.source, told.content);
    }
    // The floor fills up to the limit: from now on, cleaning up comes first (told once each time it gets there).
    const onFloor = event.state.floor.length;
    if (onFloor >= FLOOR_LIMIT && this.floorCount < FLOOR_LIMIT) events.push({ source: "system", content: `${onFloor} things lie on the garage floor now. ${CLEAN_UP}` });
    this.floorCount = onFloor;
    return events;
  }

  /** Things to clear away (not the one in hand) and no reminder for CLEANUP_REMIND_MS. */
  private cleanupDue(now: number, state: JobState): boolean {
    return pendingCleanup(state).length > 0 && now - this.lastCleanupAt >= CLEANUP_REMIND_MS;
  }

  /**
   * The reminder on its own, when they are busy with things the guide is not told (walking, looking) and the
   * clean-up is due (web/index.tsx asks every few seconds); null when it is not.
   */
  cleanupReminder(now: number, state: JobState): OutEvent | null {
    if (state.finishedAt !== null || !this.cleanupDue(now, state)) return null;
    this.lastCleanupAt = now;
    return { source: "system", content: `The technician has not cleaned up yet: ${cleanupWords(state, true)}. The job is not done until they have. Remind them in one short line, in your own words.` };
  }

  /** The sandbox was reset to a new job (its complaints, from the job card): forget what was told. */
  reset(_now: number, complaints: readonly string[] = [], first?: string): OutEvent[] {
    this.candidate = null;
    this.toldFocus = null;
    this.lastGazeEventAt = -Infinity;
    this.lastContent.clear();
    this.floorCount = 0;
    this.throws = 0;
    this.repeats.clear();
    this.lastCleanupAt = -Infinity;
    const events: OutEvent[] = [];
    const card = complaints.length ? ` The new complaints: ${complaints.map((c) => `"${c}"`).join(" ")}` : "";
    const start = first ? ` Tell the technician where to start: the first complaint, so ${first}.` : "";
    this.out(events, "user", `The technician reset the demo: a new job, the earlier complaints are gone. The shelf is full, every part is on the car, nothing is marked, reported or fixed, nothing is in hand.${card}${start}`);
    return events;
  }
}

// ── Motion: the glasses' accelerometer ────────────────────────────────────

/** A posture change must hold this long to count. */
export const POSTURE_MS = 500;
/** After walking, the technician must stay put this long for the walk to be told. */
export const STOP_MS = 1000;
/** A walk must end at least this far (m) from where it began; shorter is a shuffle. */
export const WALK_MIN_M = 1.5;

export type MotionEvent = CrouchEvent | WalkEvent;
export type MotionSample = { crouching: boolean; moving: boolean; x: number; z: number };

/**
 * Posture changes are told once they have held for POSTURE_MS. Walking is told
 * ONCE, when the technician has stopped and stayed put for STOP_MS after
 * walking at least WALK_MIN_M, with where they now stand. Nothing for a
 * shuffled step or while still walking, and nothing when they end up where
 * they already were.
 */
export class MotionPolicy {
  private told: boolean | null = null;
  private candidate: boolean | null = null;
  private candidateSince = 0;
  private place: string | null = null;
  private walk: { x: number; z: number } | null = null;
  private stillSince: number | null = null;
  private lastX = 0;
  private lastZ = 0;

  /** Call often (a few Hz). The first sample only says where things stand. */
  sample(now: number, s: MotionSample): MotionEvent[] {
    const events: MotionEvent[] = [];
    if (this.told === null) {
      this.told = this.candidate = s.crouching;
      this.place = standingAt(s.x, s.z);
      this.candidateSince = now;
      this.lastX = s.x;
      this.lastZ = s.z;
      return events;
    }
    if (s.crouching !== this.candidate) {
      this.candidate = s.crouching;
      this.candidateSince = now;
    }
    if (this.candidate !== this.told && now - this.candidateSince >= POSTURE_MS) {
      this.told = this.candidate;
      events.push({ type: "crouch", crouching: s.crouching, at: now });
    }

    if (s.moving) {
      this.walk ??= { x: this.lastX, z: this.lastZ };
      this.stillSince = null;
    } else if (this.walk) {
      this.stillSince ??= now;
      if (now - this.stillSince >= STOP_MS) {
        const far = Math.hypot(s.x - this.walk.x, s.z - this.walk.z) >= WALK_MIN_M;
        this.walk = null;
        this.stillSince = null;
        if (far) this.arrived(now, s.x, s.z, events);
      }
    }
    this.lastX = s.x;
    this.lastZ = s.z;
    return events;
  }

  private arrived(now: number, x: number, z: number, events: MotionEvent[]) {
    const place = standingAt(x, z);
    if (place === this.place) return;
    this.place = place;
    events.push({ type: "walk", place, at: now });
  }
}


// ── The job in words ──────────────────────────────────────────────────────

/** Ends an event that needs no answer. */
export const NO_REPLY = "No reply needed.";

/** The faults the glasses have marked and not yet fixed. */
const marked = (state: JobState): PartId[] => state.found.filter((id) => state.faults.includes(id) && !state.fixed.includes(id));

/** "the Ferrant lamp with the yellow tag, first from the left on ... (box-06)": where a part's spare is, for the guide. */
function spareText(state: JobState, partId: PartId): string {
  const s = spareWhere(state, partId);
  return s.box_id ? `${s.where} (${s.box_id})` : s.where;
}

/** How often, at most, the guide is asked to remind them to clean up while they do something else. */
export const CLEANUP_REMIND_MS = 40_000;

const mentionsCleanup = (content: string) => /clean up|scrap bin/.test(content);

/** The next step after a fix: a marked fault still to do, the next open complaint and where to look, or the clean-up. */
function nextStep(state: JobState): string {
  const todo = marked(state)[0];
  if (todo) return `Next: the ${getPart(todo).name} (${todo}), marked faulty: take it off; its spare is ${spareText(state, todo)}.`;
  const open = jobCard(state, false).find((row) => row.status === "open");
  if (open) return `Next complaint: "${open.complaint}": ${WHERE_TO_LOOK[open.kind]}.`;
  const off = emptyPlaces(state);
  if (off.length) return `Still off the car: ${off.map((id) => getPart(id).name).join(", ")}: it goes back on.`;
  return toClear(state).length ? `Then clean up before the job is done: ${cleanupWords(state)}.` : "";
}

/** The job is complete: how long it took, and a job well done. */
function jobDone(state: JobState): string {
  const p = progress(state);
  const took = state.finishedAt === null ? "" : ` in ${duration(state.finishedAt - state.startedAt)}`;
  return `All ${p.total} complaints are fixed, nothing is off the car and nothing is left lying about: the job is complete${took}. Tell the technician it is a job well done.`;
}

/** A job event as the guide is told: always a system event; only what is picked up and what is fitted. Null: nothing to tell. */
export function describeJobEvent(event: JobEvent): OutEvent | null {
  const done = (text: string): OutEvent => ({ source: "system", content: `Done by the technician: ${text}` });
  switch (event.type) {
    case "picked": {
      const { item, from, partId, state } = event;
      const own = originalOf(item);
      if (own) {
        const words = itemWords(state, item);
        // A part not marked reads the same taken off, faulty or sound.
        if (from === "car" && marked(state).includes(own)) {
          return done(`took ${words} (the faulty one). It is in their hand. Its spare is ${spareText(state, own)}. In one short sentence of your own: it goes in the scrap bin by the right wall, then the spare.`);
        }
        // off the car a faulty part is found (shared/job.ts pick), so one not found here is a good part
        if (from === "car") return done(`took ${words}. It is a good part, not broken. It is in their hand. In one short sentence of your own: it goes back on the car.`);
        return done(`picked up ${words}. It is in their hand. ${NO_REPLY}`);
      }
      const words = itemWords(state, item);
      if (from === "car" && partId) {
        const part = getPart(partId);
        const undone = state.faults.includes(partId) ? ` The ${part.name} is no longer fixed.` : "";
        return done(`took the spare back off the ${part.name} (${part.id}): ${words}. It is in their hand.${undone} ${NO_REPLY}`);
      }
      const again = from === "floor" ? " again, from where they had put it down" : "";
      const number = boxById(item)?.partNumber;
      const todo = marked(state);
      const fits = todo.filter((id) => getPart(id).serial === number);
      let verdict = NO_REPLY;
      if (fits.length) {
        const target = getPart(fits[0]);
        const on = placeOf(state, fits[0]).holds !== "nothing";
        verdict = `It is the right spare for the ${target.name} (${target.id}). Tell them to fit it to the ${target.name}'s place${on ? ", once the broken one is off: they have to put this down to take it off" : ""}.`;
      } else if (todo.length) {
        verdict = `It is not the spare for the faults marked so far (${todo.map((id) => getPart(id).name).join(", ")}). Tell them to put it back in its place (a click on its outline there); the spare they need is ${spareText(state, todo[0])}.`;
      }
      return done(`picked up ${words}${again}. It is in their hand. ${verdict}`);
    }
    case "fitted": {
      const part = getPart(event.partId);
      const p = progress(event.state);
      const own = originalOf(event.item);
      const fitted = own
        ? `The technician put the ${part.name} (${part.id}) back on the car.`
        : event.fixedNow
          ? `The technician fitted the spare in their hand to the ${part.name} (${part.id}): it is fixed.`
          : `The technician fitted the spare in their hand to the ${part.name} (${part.id}).`;
      if (event.complete) return { source: "system", content: `${fitted} ${jobDone(event.state)}` };
      if (!event.fixedNow) return { source: "system", content: `${fitted} ${NO_REPLY}` };
      if (p.fixed === p.total && !emptyPlaces(event.state).length) {
        // every complaint fixed, but the job is not done: the broken parts to bin, things lying about
        return { source: "system", content: `${fitted} All ${p.total} complaints are fixed, but the job is not done until the garage is cleaned up: ${cleanupWords(event.state)}. Tell them, in your own words.` };
      }
      const open = p.total - p.fixed;
      return {
        source: "system",
        content: `${fitted} ${p.fixed} fixed, ${open} complaint${open === 1 ? "" : "s"} still open. ${nextStep(event.state)} Tell the technician the progress and the next step in one or two short sentences.`,
      };
    }
    case "refused": {
      const { refusal, state } = event;
      if (!refusal.item || refusal.code === "nothing_held" || refusal.code === "no_place") return null;
      const part = getPart(event.partId);
      const what = itemWords(state, refusal.item);
      // A part not marked reads alike, faulty or sound: the part still on the car, or a spare whose number does not match.
      const known = marked(state).includes(event.partId);
      const reason =
        refusal.code === "occupied"
          ? `the ${part.name} is still on the car: it has to come off first. Tell them to put down what they hold and take the ${part.name} off.`
          : refusal.code === "not_its_place"
            ? `it is not that part: it goes back in its own place. Tell them.`
            : `the spare does not match the ${part.name}'s part number. Tell them to put it down${known ? `: the right spare is ${spareText(state, event.partId)}` : " and check the label against the part's number"}.`;
      return { source: "system", content: `Problem: the technician tried to fit ${what} to the ${part.name} (${part.id}), and it was refused: ${reason} It is still in their hand.` };
    }
    case "found": {
      // The glasses marked a fault (by sight, or confirming the part the technician named): the guide may know it now.
      const { partId, by, state } = event;
      const part = getPart(partId);
      const how = by === "voice" ? `confirmed the ${part.name} (${part.id}) the technician named: it is faulty` : `just marked the ${part.name} (${part.id}) as faulty`;
      const next = placeOf(state, partId).holds === "nothing" ? "it is already off the car: it goes in the scrap bin by the right wall, then the spare" : "take it off the car, then fetch the spare";
      return { source: "system", content: `The glasses ${how}. Its spare is ${spareText(state, partId)}. Acknowledge it in one short line and tell them the next step: ${next}.` };
    }
    case "dropped":
      return null; // told when it hits the floor (landed), if thrown
    case "landed": {
      if (!event.thrown) return null;
      const { item, state } = event;
      const own = originalOf(item);
      // A part not marked: the same words faulty or sound.
      const what = own
        ? state.found.includes(own) && state.faults.includes(own)
          ? "put it in the scrap bin by the right wall: it is broken"
          : "pick it up and put it back on the car: it is a good part"
        : "pick it up and put it back in its place, or fit it if it is the one they need";
      return {
        source: "system",
        urgent: true,
        content: `Done by the technician: threw ${itemWords(state, item)}; it lies on the floor. Your annoyance has gone up (state "annoyance"): react now, angrier, in one short line (never insulting), and tell them to ${what}.`,
      };
    }
    case "binned":
    case "returned": {
      // the last thing cleared away completes the job; anything before it is not told
      if (!event.complete) return null;
      const what = event.type === "binned" ? `put the broken ${getPart(event.partId).name} in the scrap bin` : `put ${itemWords(event.state, event.item)} back in its place`;
      return { source: "system", content: `The technician ${what}: the garage is clean. ${jobDone(event.state)}` };
    }
    case "bin_refused":
    case "reset":
      return null;
  }
}

/** The guide's fixation once the floor is full (FLOOR_LIMIT): the floor first, the job after. */
export const CLEAN_UP = `From now on, until fewer than ${FLOOR_LIMIT} are left: the floor first. Every reply tells them to clean up before anything else (pick each up: a marked broken part to the scrap bin, a spare back in its place, any other part back on the car); the job waits.`;

/** The app state "floor": how many items lie on the floor and which, and the clean-up rule once there are too many. */
export function floorWords(state: JobState): string {
  const n = state.floor.length;
  if (!n) return "Nothing lies on the floor.";
  const list = state.floor.map((item) => itemWords(state, item)).join("; ");
  return `${n} on the floor: ${list}.${n >= FLOOR_LIMIT ? ` Too many. ${CLEAN_UP}` : ""}`;
}

/** No pick or fit for this long: the guide is told the technician may be stuck (web/index.tsx). */
export const IDLE_MS = 45_000;

/**
 * Nothing has happened for a while: the next step, and what to point at if they are stuck. Only marked faults
 * are named (never a fault the glasses have not marked).
 */
export function describeIdle(state: JobState, seconds: number): OutEvent {
  if (state.floor.length >= FLOOR_LIMIT && !state.held) {
    return { source: "system", content: `Nothing has happened for ${seconds} s, and ${state.floor.length} things still lie on the floor. Tell them in one short sentence to clean up first: ${itemWords(state, state.floor[0])} to start with.` };
  }
  let next: string;
  const held = state.held;
  const todo = marked(state);
  // a broken part left lying about comes first: binning it is part of the job
  const unbinned = pendingCleanup(state).map(originalOf).find((id) => id && state.faults.includes(id));
  if (unbinned) {
    return { source: "system", content: `Nothing has happened for ${seconds} s. The broken ${getPart(unbinned).name} (${unbinned}) still lies about: it goes in the scrap bin by the right wall before anything else. Tell them in one short line, your own words.` };
  }
  const heldFor = held && !originalOf(held) ? todo.find((id) => getPart(id).serial === boxById(held)?.partNumber) : undefined;
  if (heldFor) next = `They hold the right spare for the ${getPart(heldFor).name} (${heldFor}): it goes in that place${placeOf(state, heldFor).holds === "nothing" ? "" : ", once the broken one is off"}. point_at the ${heldFor}.`;
  else if (held && originalOf(held) && todo.includes(originalOf(held)!)) next = `They hold the broken ${getPart(originalOf(held)!).name}: it goes in the scrap bin, by the right wall; then its spare, ${spareText(state, originalOf(held)!)}. point_at the spare.`;
  else if (todo.length) {
    const id = todo[0];
    next = placeOf(state, id).holds === "nothing" ? `The ${getPart(id).name} (${id}) is off: its spare is ${spareText(state, id)}. point_at the spare.` : `The ${getPart(id).name} (${id}) is marked faulty and still on the car: take it off. point_at the ${id}.`;
  } else {
    const open = jobCard(state, false).find((row) => row.status === "open");
    next = open ? `The next complaint: "${open.complaint}": ${WHERE_TO_LOOK[open.kind]}. Do not point: you do not know which part it is.` : nextStep(state) || "Nothing is left to do.";
  }
  return { source: "system", content: `Nothing has happened for ${seconds} s: the technician may be stuck. ${next} Tell them the next step in one short sentence.` };
}

/** Where to start a job: the first complaint's hint (Reset). */
export const startHint = (state: JobState): string | undefined => {
  const first = state.faults[0];
  const kind = first ? kindOf(first) : null;
  return kind ? WHERE_TO_LOOK[kind] : undefined;
};
