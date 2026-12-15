// The live job, in the browser (the backend keeps nothing). The HUD and the
// world subscribe to the state; the voice layer listens to the events.
import { binHeld, landed, type BinRefusal, drop, type FoundBy, install, type InstallRefusal, markFound, newJob, pick, type PickRefusal, putBack, type PutBackRefusal, type JobState, type TakenFrom } from "../shared/job.ts";
import { drawFaults, type PartId } from "../shared/parts.ts";

export type JobEvent =
  /** `by`: seen in the glasses, or named to the assistant (which then knows already). */
  | { type: "found"; partId: PartId; by: FoundBy; state: JobState }
  /** Taken into the hand: `item` a box id or "part:<id>"; `partId` the place on the car it came off (from "car"), or the original's part. */
  | { type: "picked"; item: string; from: TakenFrom; partId: PartId | null; state: JobState }
  /** Put down (`thrown`: thrown). */
  | { type: "dropped"; item: string; thrown: boolean; state: JobState }
  | { type: "fitted"; item: string; partId: PartId; fixedNow: boolean; complete: boolean; state: JobState }
  | { type: "refused"; partId: PartId; refusal: InstallRefusal; state: JobState }
  /** A broken part put in the scrap bin. */
  | { type: "binned"; item: string; partId: PartId; complete: boolean; state: JobState }
  /** The bin refused what is in hand (a spare, or a part that is not broken); it stays in hand. */
  | { type: "bin_refused"; item: string; code: "spare" | "not_broken"; state: JobState }
  /** An item hit the floor (its first time since it left the hand): `thrown` or put down. */
  | { type: "landed"; item: string; thrown: boolean; state: JobState }
  /** A spare put back in its place on the shelf or in the wheel stand. */
  | { type: "returned"; item: string; complete: boolean; state: JobState }
  | { type: "reset"; state: JobState };

export type JobStore = {
  snapshot(): JobState;
  /** Called with the new state after every change. */
  subscribe(listener: (state: JobState) => void): () => void;
  onEvent(listener: (event: JobEvent) => void): () => void;
  /** Mark a fault found (`by` defaults to "gaze"); a part that is no fault of this job, or found already, changes nothing. */
  found(partId: PartId, by?: FoundBy): void;
  /** Take into the empty hands: a box id, a part id (off the car), or "part:<id>" (an original put down). */
  pick(target: string): { ok: true; item: string; from: TakenFrom; partId: PartId | null } | PickRefusal;
  /** Fit what is in hand to the part's (empty) place. */
  install(partId: PartId): { ok: true; item: string; fixedNow: boolean; complete: boolean } | InstallRefusal;
  /** Put down (or throw) what is in hand. */
  drop(thrown?: boolean): { ok: true; item: string } | { ok: false; reason: string };
  /** The physics: an item that left the hand hit the floor. Flagged once (until picked up); a repeat changes nothing. */
  landed(item: string, thrown: boolean): void;
  /** Put what is in hand in the scrap bin (only a broken part). */
  bin(): { ok: true; item: string; complete: boolean } | BinRefusal;
  /** Put the spare in hand back in its place (`boxId`: the place looked at). */
  putBack(boxId: string): { ok: true; item: string; complete: boolean } | PutBackRefusal;
  /** A new job: new faults drawn, the shelf full, every part on the car, nothing found, fixed or in hand. */
  reset(): void;
};

/** `draw` gives each job its faults: a new random draw by default, for the first job and every Reset. */
export function createJobStore(clock: () => number = Date.now, draw: () => readonly PartId[] = () => drawFaults()): JobStore {
  let state = newJob(clock(), draw());
  const listeners = new Set<(state: JobState) => void>();
  const eventListeners = new Set<(event: JobEvent) => void>();
  const set = (next: JobState, event: JobEvent) => {
    state = next;
    for (const listener of listeners) listener(state);
    for (const listener of eventListeners) listener(event);
  };
  return {
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    found(partId, by = "gaze") {
      const next = markFound(state, partId);
      if (next !== state) set(next, { type: "found", partId, by, state: next });
    },
    pick(target) {
      const result = pick(state, target);
      if (!result.ok) return result;
      set(result.state, { type: "picked", item: result.item, from: result.from, partId: result.partId, state: result.state });
      return { ok: true, item: result.item, from: result.from, partId: result.partId };
    },
    install(partId) {
      const result = install(state, partId, clock());
      if (!result.ok) {
        for (const listener of eventListeners) listener({ type: "refused", partId, refusal: result, state });
        return result;
      }
      set(result.state, { type: "fitted", item: result.item, partId, fixedNow: result.fixedNow, complete: result.complete, state: result.state });
      return { ok: true, item: result.item, fixedNow: result.fixedNow, complete: result.complete };
    },
    drop(thrown = false) {
      const result = drop(state);
      if (!result.ok) return result;
      set(result.state, { type: "dropped", item: result.item, thrown, state: result.state });
      return { ok: true, item: result.item };
    },
    landed(item, thrown) {
      const next = landed(state, item);
      if (next !== state) set(next, { type: "landed", item, thrown, state: next });
    },
    bin() {
      const result = binHeld(state, clock());
      if (!result.ok) {
        if (result.item && result.code !== "nothing_held") for (const listener of eventListeners) listener({ type: "bin_refused", item: result.item, code: result.code, state });
        return result;
      }
      set(result.state, { type: "binned", item: result.item, partId: result.partId, complete: result.complete, state: result.state });
      return { ok: true, item: result.item, complete: result.complete };
    },
    putBack(boxId) {
      const result = putBack(state, boxId, clock());
      if (!result.ok) return result;
      set(result.state, { type: "returned", item: result.item, complete: result.complete, state: result.state });
      return { ok: true, item: result.item, complete: result.complete };
    },
    reset() {
      const next = newJob(clock(), draw());
      set(next, { type: "reset", state: next });
    },
  };
}
