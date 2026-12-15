// The job: 3 to 5 faults to find and fix, drawn for each job (shared/parts.ts,
// drawFaults). Pure and small: every function takes
// the state and returns a new one, with `now` passed in. Tested in
// tests/job.test.ts; web/job-store.ts holds the live state in the browser.
//
// Found: the technician has looked at the faulty part (the HUD decides when;
// see FOUND_DWELL_MS), or reported it to the assistant (the report_fault tool).
// Found is the HUD's: the assistant is never told which parts are found.
//
// The hands: the technician holds one thing at a time, an "item": a spare (its
// box id, "box-08") or a car part's own original, taken off the car
// ("part:<id>"). With empty hands they take (`pick`) a spare off the shelf or
// the floor, a part off the car (its place is then empty), or a part they took
// off and put down. With something in hand they fit it (`install`) to an empty
// place, or put it down (`drop`: the world lets it fall, or throws it). A
// spare fits a place when its part number is the serial of that place's part;
// a car part's original fits only its own place.
// Fixed: a fault's place holds a spare. The job is complete when every fault
// is fixed and no place on the car is empty.
import { CANDIDATES, complaintsFor, type FaultKind, getPart, isCandidate, isPartId, kindOf, type PartId } from "./parts.ts";
import { boxById, SHELF_BOXES, type ShelfBox, spareOf, takenWords } from "./spares.ts";

/** The gaze must rest on a faulty part this long to find it... */
export const FOUND_DWELL_MS = 1200;
/** ...from no farther than this (m). */
export const FOUND_RANGE_M = 2.5;

/** How a fault was found: by sight (the HUD), or named by voice (report_fault). */
export type FoundBy = "gaze" | "voice";

export type JobState = {
  /** This job's faults, in the job card's order (drawFaults). */
  faults: PartId[];
  startedAt: number;
  /** Set when the job is complete (every fault fixed, nothing left off the car). */
  finishedAt: number | null;
  /** Fault ids, in the order found. */
  found: PartId[];
  /** Fault ids, in the order fixed. */
  fixed: PartId[];
  /** The item in the technician's hand: a box id, or "part:<id>" (a car part's original). */
  held: string | null;
  /** Spares taken from their place at least once (in hand, put down somewhere, or fitted): off the shelf. */
  moved: string[];
  /** Car parts whose original is off the car (in hand, put down, or in the bin). */
  removed: PartId[];
  /** Broken parts (a fault's original) put in the scrap bin: gone for good. */
  binned: PartId[];
  /** The spare fitted in a part's place, by part. */
  fitted: Partial<Record<PartId, string>>;
  /**
   * Items lying on the floor: each flagged when it first hits the floor after leaving the hand (thrown or put down;
   * the physics says so, `landed`), once, and unflagged when picked up.
   */
  floor: string[];
};

/** This many items on the floor and the guide wants the garage cleaned up before anything else. */
export const FLOOR_LIMIT = 3;

export function newJob(now: number, faults: readonly PartId[]): JobState {
  return { faults: [...faults], startedAt: now, finishedAt: null, found: [], fixed: [], held: null, moved: [], removed: [], binned: [], fitted: {}, floor: [] };
}

/** The item id of a car part's original, off the car. */
export const originalItem = (id: PartId) => `part:${id}`;

/** The car part an item is the original of, or null (a spare). */
export function originalOf(item: string | null): PartId | null {
  const id = item?.startsWith("part:") ? item.slice(5) : null;
  return isPartId(id) ? id : null;
}

/** Whether the part is one of this job's faults. */
export function isFault(state: JobState, partId: unknown): partId is PartId {
  return isPartId(partId) && state.faults.includes(partId);
}

/** The boxes standing in their place on the shelf or in the wheel stand: never taken. */
export function shelfBoxes(state: JobState): ShelfBox[] {
  return SHELF_BOXES.filter((b) => !state.moved.includes(b.id));
}

/** The boxes fitted to the car. */
export function fittedBoxes(state: JobState): string[] {
  return Object.values(state.fitted).filter((b): b is string => !!b);
}

/** The spares taken and put down somewhere: not in their place, not in hand, not fitted. */
export function looseBoxes(state: JobState): ShelfBox[] {
  const fitted = fittedBoxes(state);
  return SHELF_BOXES.filter((b) => state.moved.includes(b.id) && b.id !== state.held && !fitted.includes(b.id));
}

/** The car parts' originals put down somewhere: off the car, not in hand, not in the bin. */
export function looseOriginals(state: JobState): PartId[] {
  return state.removed.filter((id) => originalItem(id) !== state.held && !state.binned.includes(id));
}

/** What a part's place on the car holds: its original, a spare, or nothing. */
export function placeOf(state: JobState, partId: PartId): { holds: "original" } | { holds: "spare"; box: string } | { holds: "nothing" } {
  const box = state.fitted[partId];
  if (box) return { holds: "spare", box };
  return state.removed.includes(partId) ? { holds: "nothing" } : { holds: "original" };
}

/** The places on the car with nothing in them. */
export function emptyPlaces(state: JobState): PartId[] {
  return CANDIDATES.map((c) => c.id).filter((id) => placeOf(state, id).holds === "nothing");
}

/** Whether looking at this part now finds it: a fault not yet found, close enough. */
export function findsFault(state: JobState, partId: PartId, distance: number | null): boolean {
  if (!isFault(state, partId) || state.found.includes(partId)) return false;
  return distance !== null && distance <= FOUND_RANGE_M;
}

export function markFound(state: JobState, partId: PartId): JobState {
  if (!isFault(state, partId) || state.found.includes(partId)) return state;
  return { ...state, found: [...state.found, partId] };
}

/** Where a taken item came from. */
export type TakenFrom = "shelf" | "floor" | "car";

export type PickRefusal = { ok: false; code: "hands_full" | "not_there" | "fixed_on" | "empty_place"; reason: string };
export type PickResult = { ok: true; state: JobState; item: string; from: TakenFrom; partId: PartId | null } | PickRefusal;

const heldName = (item: string) => {
  const own = originalOf(item);
  if (own) return `the ${getPart(own).name}`;
  const box = boxById(item);
  return box ? box.partNumber : item;
};

/**
 * Take something into the empty hands: a box id (a spare on the shelf or put down), "part:<id>" (a car part's
 * original put down), or a part id (off the car: its original, or the spare fitted there; a fixed fault is then
 * no longer fixed).
 */
export function pick(state: JobState, target: string): PickResult {
  const result = take(state, target);
  if (!result.ok) return result;
  // picked up: off the floor (its flag cleared); with something in hand the job is not complete
  const floor = result.state.floor.includes(result.item) ? result.state.floor.filter((i) => i !== result.item) : result.state.floor;
  return { ...result, state: { ...result.state, floor, finishedAt: null } };
}

/**
 * An item put down or thrown has hit the floor: flag it, once. The same state (nothing to tell) when it is not lying
 * somewhere (in hand, fitted, back in its place) or is flagged already.
 */
export function landed(state: JobState, item: string): JobState {
  if (state.floor.includes(item)) return state;
  const own = originalOf(item);
  const loose = own ? looseOriginals(state).includes(own) : looseBoxes(state).some((b) => b.id === item);
  return loose ? { ...state, floor: [...state.floor, item] } : state;
}

function take(state: JobState, target: string): PickResult {
  if (state.held) return { ok: false, code: "hands_full", reason: `Hands full: put ${heldName(state.held)} down first.` };
  const own = originalOf(target);
  if (own) {
    if (!state.removed.includes(own)) return { ok: false, code: "not_there", reason: `The ${getPart(own).name} is on the car.` };
    if (state.binned.includes(own)) return { ok: false, code: "not_there", reason: `The ${getPart(own).name} is in the bin.` };
    return { ok: true, state: { ...state, held: target }, item: target, from: "floor", partId: own };
  }
  if (isPartId(target)) {
    const name = getPart(target).name;
    if (!isCandidate(target)) return { ok: false, code: "fixed_on", reason: `The ${name} does not come off.` };
    const place = placeOf(state, target);
    if (place.holds === "nothing") return { ok: false, code: "empty_place", reason: `The ${name} is off the car already.` };
    if (place.holds === "spare") {
      const fitted = { ...state.fitted };
      delete fitted[target];
      const next = { ...state, held: place.box, fitted, fixed: state.fixed.filter((id) => id !== target), finishedAt: null };
      return { ok: true, state: next, item: place.box, from: "car", partId: target };
    }
    // A faulty part in hand is found, marked by the glasses or not (the glasses' mark is only a help).
    const found = isFault(state, target) && !state.found.includes(target) ? [...state.found, target] : state.found;
    return { ok: true, state: { ...state, held: originalItem(target), removed: [...state.removed, target], found, finishedAt: null }, item: originalItem(target), from: "car", partId: target };
  }
  const box = boxById(target);
  if (!box || fittedBoxes(state).includes(target)) return { ok: false, code: "not_there", reason: "That spare is not there to take." };
  const from: TakenFrom = state.moved.includes(target) ? "floor" : "shelf";
  return { ok: true, state: { ...state, held: target, moved: from === "shelf" ? [...state.moved, target] : state.moved }, item: target, from, partId: null };
}

export type DropResult = { ok: true; state: JobState; item: string } | { ok: false; reason: string };

/** Put down what is in hand (the world lets it fall where the hand is, or throws it). */
export function drop(state: JobState): DropResult {
  if (!state.held) return { ok: false, reason: "Nothing in hand." };
  return { ok: true, state: { ...state, held: null }, item: state.held };
}

export type BinRefusal = { ok: false; code: "nothing_held" | "spare" | "not_broken"; reason: string; item: string | null };
export type BinResult = { ok: true; state: JobState; item: string; partId: PartId; complete: boolean } | BinRefusal;

/** Put what is in hand in the scrap bin: only a broken part (a fault's original, off the car). The last thing to clear away completes the job. */
export function binHeld(state: JobState, now: number): BinResult {
  const item = state.held;
  if (!item) return { ok: false, code: "nothing_held", reason: "Nothing in hand.", item: null };
  const own = originalOf(item);
  if (!own) return { ok: false, code: "spare", reason: "A new spare does not go in the bin: fit it, or put it back where it came from.", item };
  if (!isFault(state, own)) return { ok: false, code: "not_broken", reason: `The ${getPart(own).name} is not broken: it goes back on the car.`, item };
  const next = settle({ ...state, held: null, binned: [...state.binned, own] }, now);
  return { ok: true, state: next, item, partId: own, complete: next.finishedAt !== null };
}

export type PutBackRefusal = { ok: false; code: "nothing_held" | "not_spare" | "not_its_place"; reason: string; item: string | null };
export type PutBackResult = { ok: true; state: JobState; item: string; complete: boolean } | PutBackRefusal;

/** Put the spare in hand back in its own place on the shelf or in the wheel stand (`boxId`: the place looked at). */
export function putBack(state: JobState, boxId: string, now: number): PutBackResult {
  const item = state.held;
  if (!item) return { ok: false, code: "nothing_held", reason: "Nothing in hand.", item: null };
  if (originalOf(item)) return { ok: false, code: "not_spare", reason: `${capital(heldName(item))} goes on the car, not on the shelf.`, item };
  if (item !== boxId) return { ok: false, code: "not_its_place", reason: `That is another spare's place: ${heldName(item)} goes back where it came from.`, item };
  const next = settle({ ...state, held: null, moved: state.moved.filter((id) => id !== item) }, now);
  return { ok: true, state: next, item, complete: next.finishedAt !== null };
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type InstallRefusal = {
  ok: false;
  code: "nothing_held" | "no_place" | "occupied" | "wrong_part" | "not_its_place";
  reason: string;
  /** The item in hand (a box id or "part:<id>"); null when nothing is. */
  item: string | null;
};
export type InstallResult = { ok: true; state: JobState; item: string; partId: PartId; fixedNow: boolean; complete: boolean } | InstallRefusal;

/**
 * What has to be cleared away before the job is done (the job card's "Clean up" row): each fault's broken
 * original not yet in the scrap bin (in hand or lying about), then anything else lying about (a spare not back
 * in its place, a good part off the car and put down). Item ids.
 */
export function toClear(state: JobState): string[] {
  const broken = state.removed.filter((id) => state.faults.includes(id) && !state.binned.includes(id)).map(originalItem);
  const spares = looseBoxes(state).map((b) => b.id);
  const good = looseOriginals(state).filter((id) => !state.faults.includes(id)).map(originalItem);
  return [...broken, ...spares, ...good];
}

/** Whether the job is complete: every fault fixed, no place on the car empty, the hands empty, nothing to clear away. */
export function isComplete(state: JobState): boolean {
  return state.faults.every((id) => state.fixed.includes(id)) && emptyPlaces(state).length === 0 && state.held === null && toClear(state).length === 0;
}

/** The finish time set once the job is complete (kept if it was already), cleared when it is not. */
function settle(state: JobState, now: number): JobState {
  const finishedAt = isComplete(state) ? (state.finishedAt ?? now) : null;
  return finishedAt === state.finishedAt ? state : { ...state, finishedAt };
}

/**
 * Fit what is in hand to a part's place. Refused (it stays in hand) unless the place is empty and the item
 * belongs there: a spare whose part number is the part's serial, or the part's own original.
 */
export function install(state: JobState, partId: PartId, now: number): InstallResult {
  const item = state.held;
  if (!item) return { ok: false, code: "nothing_held", reason: "Nothing in hand: take a spare first.", item: null };
  const name = isPartId(partId) ? getPart(partId).name : partId;
  if (!isCandidate(partId)) return { ok: false, code: "no_place", reason: `Nothing is fitted to the ${name} here.`, item };
  if (placeOf(state, partId).holds !== "nothing") return { ok: false, code: "occupied", reason: `Take the ${name} off first.`, item };
  const own = originalOf(item);
  let next: JobState;
  let fixedNow = false;
  if (own) {
    if (own !== partId) return { ok: false, code: "not_its_place", reason: `That is the ${getPart(own).name}: it goes back in its own place.`, item };
    next = { ...state, held: null, removed: state.removed.filter((id) => id !== partId) };
  } else {
    const box = boxById(item)!;
    const serial = getPart(partId).serial!;
    if (box.partNumber !== serial) return { ok: false, code: "wrong_part", reason: `The ${name} takes ${serial}, this spare is ${box.partNumber}.`, item };
    fixedNow = isFault(state, partId);
    next = {
      ...state,
      held: null,
      fitted: { ...state.fitted, [partId]: item },
      ...(fixedNow ? { fixed: [...state.fixed, partId], found: state.found.includes(partId) ? state.found : [...state.found, partId] } : {}),
    };
  }
  const settled = settle(next, now);
  return { ok: true, state: settled, item, partId, fixedNow, complete: settled.finishedAt !== null };
}

export type Progress = { found: number; fixed: number; total: number; fixedNames: string[]; left: PartId[]; complete: boolean };

export function progress(state: JobState): Progress {
  return {
    found: state.found.length,
    fixed: state.fixed.length,
    total: state.faults.length,
    fixedNames: state.fixed.map((id) => getPart(id).name),
    left: state.faults.filter((id) => !state.fixed.includes(id)),
    complete: isComplete(state),
  };
}

export type CardRow = { complaint: string; kind: FaultKind; status: "open" | "found" | "fixed"; partId: PartId | null };

/**
 * The job card: each complaint and how far it has got. The rows of a kind are
 * filled in the order its faults were fixed, then found, never by which fault
 * drew which line: two complaints of a kind read alike, and a row says nothing
 * about the other's side. `withFound: false` (the assistant's view) shows only fixed.
 */
export function jobCard(state: JobState, withFound = true): CardRow[] {
  const lines = complaintsFor(state.faults);
  const done = new Map<FaultKind, { partId: PartId; status: "found" | "fixed" }[]>();
  for (const id of state.fixed) push(done, kindOf(id)!, { partId: id, status: "fixed" });
  if (withFound) for (const id of state.found) if (!state.fixed.includes(id)) push(done, kindOf(id)!, { partId: id, status: "found" });
  const used = new Map<FaultKind, number>();
  return lines.map(({ kind, complaint }) => {
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    const got = done.get(kind)?.[n];
    return { complaint, kind, status: got?.status ?? "open", partId: got?.partId ?? null };
  });
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  map.set(key, [...(map.get(key) ?? []), value]);
}

/** "4 min 05 s". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m} min ${String(s % 60).padStart(2, "0")} s` : `${s} s`;
}

/** The name of a box's spare, from its true part number (in hand, read up close). */
export const boxSpareName = (box: ShelfBox) => spareOf(box.partNumber)?.name ?? box.partNumber;

/**
 * An item as the assistant hears of it: a spare by its look and where it stood ("the Ferrant lamp with the yellow tag
 * that stood ... (box-08)"), a car part's original by name ("the Left front fender (fender_front_left), off the car").
 * Never a number.
 */
export function itemWords(state: JobState, item: string): string {
  const own = originalOf(item);
  if (own) return `the ${getPart(own).name} (${own}), off the car`;
  const box = boxById(item);
  return box ? `${takenWords(box, shelfBoxes(state))} (${box.id})` : item;
}

/** What is in hand, for the HUD (the technician knows what they hold): "FD-6201 Front fender, left-hand", "Left front fender (off the car)". */
export function heldLabel(item: string): string {
  const own = originalOf(item);
  if (own) return `${getPart(own).name} (off the car)`;
  const box = boxById(item);
  return box ? `${box.partNumber} ${boxSpareName(box)}` : item;
}
