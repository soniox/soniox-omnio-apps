// The first version's four faults, one at each corner, as a fixed job for the
// tests that walk a job through (the app draws its faults at random:
// shared/parts.ts, drawFaults; tests/job.test.ts checks the draw).
import { drop, type JobState, pick } from "../shared/job.ts";
import { type Candidate, CLASSIC_FAULTS, complaintsFor, getPart, type PartId } from "../shared/parts.ts";
import type { JobStore } from "../web/job-store.ts";

export { CLASSIC_FAULTS };

/** The classic faults with their registry data and complaint. */
export const FAULTS: readonly (Candidate & { complaint: string })[] = CLASSIC_FAULTS.map((id, i) => ({
  ...(getPart(id) as Candidate),
  complaint: complaintsFor(CLASSIC_FAULTS)[i].complaint,
}));

export const TOTAL = FAULTS.length;

/** For createJobStore: every job the classic one. */
export const classic = () => CLASSIC_FAULTS;

/** A part's place emptied: its original taken off the car and put down (pure). */
export function offCar(job: JobState, id: PartId): JobState {
  const taken = pick(job, id);
  if (!taken.ok) throw new Error(taken.reason);
  const put = drop(taken.state);
  if (!put.ok) throw new Error(put.reason);
  return put.state;
}

/**
 * What a store needs to fix a part: take it off and, if it is broken, into the scrap bin (a sound one is put down),
 * then take the spare. Then `store.install(id)` fits it.
 */
export function readyToFit(store: JobStore, id: PartId, box: string) {
  const job = store.snapshot();
  if (!job.removed.includes(id) || (job.faults.includes(id) && !job.binned.includes(id))) {
    const taken = store.pick(job.removed.includes(id) ? `part:${id}` : id);
    if (!taken.ok) throw new Error(taken.reason);
    if (!job.faults.includes(id)) store.drop();
    else if (!store.bin().ok) throw new Error(`the ${id} would not go in the bin`);
  }
  const spare = store.pick(box);
  if (!spare.ok) throw new Error(spare.reason);
}
