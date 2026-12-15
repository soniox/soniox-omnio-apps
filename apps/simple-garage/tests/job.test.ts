// The job (shared/job.ts) and its store (web/job-store.ts): find; the hands
// (take, put down, take off the car, fit); a wrong part refused, fix,
// progress, the win, reset.
import assert from "node:assert/strict";
import { test } from "node:test";
import { binHeld, drop, duration, emptyPlaces, findsFault, FOUND_RANGE_M, install, isComplete, looseBoxes, markFound, newJob, pick, placeOf, progress, putBack, shelfBoxes, toClear } from "../shared/job.ts";
import { CANDIDATES, COMPLAINTS, drawFaults, isValidJob, kindOf, MAX_FAULTS, MIN_FAULTS, type PartId, seeded } from "../shared/parts.ts";
import { jobCard } from "../shared/job.ts";
import { classic, CLASSIC_FAULTS, FAULTS, offCar, readyToFit, TOTAL } from "./classic.ts";
import { SHELF_BOXES } from "../shared/spares.ts";
import { createJobStore, type JobEvent } from "../web/job-store.ts";

const boxOf = (partNumber: string) => SHELF_BOXES.find((b) => b.partNumber === partNumber)!.id;

test("finding: a fault, close enough; never a sound part, never twice", () => {
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal(findsFault(job, "wheel_rear_left", 2), true);
  assert.equal(findsFault(job, "wheel_rear_left", FOUND_RANGE_M + 0.1), false, "too far");
  assert.equal(findsFault(job, "wheel_rear_left", null), false, "distance unknown");
  assert.equal(findsFault(job, "brake_disc_front_right", 0.9), true, "crouching by the wheel");
  assert.equal(findsFault(job, "brake_disc_front_right", 3.2), false);
  assert.equal(findsFault(job, "bonnet", 1), false, "not a fault");
  const found = markFound(job, "brake_disc_front_right");
  assert.deepEqual(found.found, ["brake_disc_front_right"]);
  assert.equal(findsFault(found, "brake_disc_front_right", 1), false, "already found");
  assert.equal(markFound(found, "brake_disc_front_right"), found);
  assert.equal(markFound(found, "bonnet"), found);
});

test("the hands: one thing at a time; taken from the shelf, put down, taken again from the floor", () => {
  let job = newJob(0, CLASSIC_FAULTS);
  assert.equal(shelfBoxes(job).length, SHELF_BOXES.length);
  const first = pick(job, "box-06");
  assert.ok(first.ok && first.from === "shelf");
  job = first.state;
  assert.equal(job.held, "box-06");
  assert.ok(!shelfBoxes(job).some((b) => b.id === "box-06"), "the box has left the shelf");
  const full = pick(job, "box-08");
  assert.ok(!full.ok && full.code === "hands_full", "one thing at a time");
  const put = drop(job);
  assert.ok(put.ok && put.item === "box-06");
  job = put.state;
  assert.equal(job.held, null);
  assert.deepEqual(looseBoxes(job).map((b) => b.id), ["box-06"], "put down, not back on the shelf");
  const again = pick(job, "box-06");
  assert.ok(again.ok && again.from === "floor");
  assert.equal(drop(newJob(0, CLASSIC_FAULTS)).ok, false, "nothing to put down");
  assert.equal(pick(newJob(0, CLASSIC_FAULTS), "box-99").ok, false);
});

test("taking a part off the car: its place is empty, the original in hand; only it goes back there", () => {
  let job = newJob(0, CLASSIC_FAULTS);
  const off = pick(job, "headlamp_front_left");
  assert.ok(off.ok && off.from === "car" && off.item === "part:headlamp_front_left");
  job = off.state;
  assert.deepEqual(emptyPlaces(job), ["headlamp_front_left"]);
  assert.equal(placeOf(job, "headlamp_front_left").holds, "nothing");
  assert.equal((pick(newJob(0, CLASSIC_FAULTS), "bonnet") as { code: string }).code, "fixed_on", "the bonnet does not come off");
  assert.equal((install(job, "headlamp_front_right", 1) as { code: string }).code, "occupied", "its sibling is still on");
  job = offCar((drop(job) as { state: typeof job }).state, "headlamp_front_right");
  const wrongPlace = install((pick(job, "part:headlamp_front_left") as { state: typeof job }).state, "headlamp_front_right", 1);
  assert.equal((wrongPlace as { code: string }).code, "not_its_place");
  const back = install((pick(job, "part:headlamp_front_left") as { state: typeof job }).state, "headlamp_front_left", 1);
  assert.ok(back.ok && !back.fixedNow, "put back: still the old part");
  assert.deepEqual(back.state.removed, ["headlamp_front_right"]);
});

test("fitting: a look-alike is refused with the reason and stays in hand; so is a part still on the car, or empty hands", () => {
  let job = newJob(0, CLASSIC_FAULTS);
  assert.equal((install(job, "headlamp_front_left", 1) as { code: string }).code, "nothing_held");
  const onCar = pick(job, boxOf("HL-2793"));
  assert.ok(onCar.ok);
  assert.equal((install(onCar.state, "headlamp_front_left", 1) as { code: string }).code, "occupied", "the broken lamp is still on");
  job = offCar(job, "headlamp_front_left");
  const picked = pick(job, boxOf("HL-2739"));
  assert.ok(picked.ok);
  job = picked.state;
  const wrong = install(job, "headlamp_front_left", 1);
  assert.ok(!wrong.ok);
  assert.equal(wrong.code, "wrong_part");
  assert.equal(wrong.reason, "The Front-left headlamp takes HL-2793, this spare is HL-2739.");
  assert.equal((install(job, "bonnet", 1) as { code: string }).code, "no_place");
  assert.equal(job.held, boxOf("HL-2739"), "still in hand");
});

test("every fault fits only its own spare: the box whose part number is the part's serial", () => {
  for (const fault of FAULTS) {
    for (const box of SHELF_BOXES) {
      const picked = pick(offCar(newJob(0, CLASSIC_FAULTS), fault.id), box.id);
      assert.ok(picked.ok);
      const result = install(picked.state, fault.id, 1);
      assert.equal(result.ok, box.partNumber === fault.serial, `${box.partNumber} on ${fault.id}`);
    }
  }
});

test("a spare taken back off the car: the fault is no longer fixed", () => {
  let job = offCar(newJob(0, CLASSIC_FAULTS), "mirror_right");
  job = (pick(job, boxOf("MR-4471")) as { state: typeof job }).state;
  const fit = install(job, "mirror_right", 1);
  assert.ok(fit.ok && fit.fixedNow);
  const out = pick(fit.state, "mirror_right");
  assert.ok(out.ok && out.item === boxOf("MR-4471") && out.from === "car");
  assert.deepEqual(out.state.fixed, []);
  assert.equal(placeOf(out.state, "mirror_right").holds, "nothing");
});

test("fixing all four: progress after each, the win with the time, then reset restores everything", () => {
  let t = 10_000;
  const store = createJobStore(() => t, classic);
  const events: JobEvent[] = [];
  store.onEvent((e) => events.push(e));
  store.found("headlamp_front_left");
  FAULTS.forEach((fault, i) => {
    readyToFit(store, fault.id, boxOf(fault.serial));
    t += 60_000;
    const result = store.install(fault.id);
    assert.ok(result.ok);
    assert.equal(result.complete, i === TOTAL - 1);
    const p = progress(store.snapshot());
    assert.equal(p.fixed, i + 1);
    assert.equal(p.left.length, TOTAL - i - 1);
  });
  const done = store.snapshot();
  assert.equal(done.finishedAt, 10_000 + 4 * 60_000);
  assert.equal(duration(done.finishedAt! - done.startedAt), "4 min 00 s");
  assert.deepEqual([...done.found].sort(), FAULTS.map((f) => f.id).sort(), "fitting a fault also finds it");
  assert.equal(done.held, null);
  assert.equal(shelfBoxes(done).length, SHELF_BOXES.length - 4);
  assert.equal((store.install("headlamp_front_left") as { code: string }).code, "nothing_held");
  assert.deepEqual(events.map((e) => e.type).slice(0, 5), ["found", "picked", "binned", "picked", "fitted"]);
  assert.ok((events.filter((e) => e.type === "fitted").at(-1) as { complete?: boolean }).complete);

  store.reset();
  const fresh = store.snapshot();
  assert.deepEqual(
    { found: fresh.found, fixed: fresh.fixed, held: fresh.held, moved: fresh.moved, removed: fresh.removed, fitted: fresh.fitted, finishedAt: fresh.finishedAt },
    { found: [], fixed: [], held: null, moved: [], removed: [], fitted: {}, finishedAt: null },
  );
  assert.equal(shelfBoxes(fresh).length, SHELF_BOXES.length);
  assert.equal(events.at(-1)!.type, "reset");
});

test("duration reads as minutes and seconds", () => {
  assert.equal(duration(4_000), "4 s");
  assert.equal(duration(65_400), "1 min 05 s");
});

test("a job draws 3 to 5 faults, never more than two of a kind, and in time every candidate and every count", () => {
  const random = seeded(42);
  const seen = new Set<PartId>();
  const counts = new Set<number>();
  for (let i = 0; i < 2000; i++) {
    const faults = drawFaults(random);
    assert.ok(faults.length >= MIN_FAULTS && faults.length <= MAX_FAULTS, `${faults.length} faults`);
    assert.equal(new Set(faults).size, faults.length, "no part twice");
    const perKind = new Map<string, number>();
    for (const id of faults) perKind.set(kindOf(id)!, (perKind.get(kindOf(id)!) ?? 0) + 1);
    assert.ok([...perKind.values()].every((n) => n <= 2), faults.join(", "));
    assert.ok(isValidJob(faults));
    faults.forEach((id) => seen.add(id));
    counts.add(faults.length);
  }
  assert.deepEqual([...seen].sort(), CANDIDATES.map((c) => c.id).sort(), "every candidate comes up");
  assert.deepEqual([...counts].sort(), [3, 4, 5]);
  assert.deepEqual(drawFaults(seeded(7)), drawFaults(seeded(7)), "the same seed, the same job");
  assert.ok(!isValidJob(["mirror_left", "mirror_right", "wheel_front_left"].concat("mirror_left")), "a part twice");
  assert.ok(!isValidJob(["wheel_front_left", "wheel_front_right", "wheel_rear_left", "grille"]), "three wheels");
  assert.ok(!isValidJob(["bonnet", "grille", "exhaust"]), "the bonnet is never faulty");
});

test("the complaints never name a side, front or rear: they cannot tell siblings apart", () => {
  for (const lines of Object.values(COMPLAINTS)) for (const line of lines) assert.doesNotMatch(line, /\b(left|right|front[- ](left|right)|rear[- ](left|right)|passenger|driver)/i, line);
});

test("a fault outside this job is sound: never found; a new spare on it fixes nothing; the job ends with nothing off the car", () => {
  let job = newJob(0, ["exhaust", "grille", "taillight_left"]);
  assert.equal(findsFault(job, "wheel_rear_left", 1), false);
  assert.equal(markFound(job, "taillight_right"), job);
  job = offCar(job, "taillight_right");
  const sound = install((pick(job, boxOf("TL-3861")) as { state: typeof job }).state, "taillight_right", 1);
  assert.ok(sound.ok && !sound.fixedNow && !sound.complete, "fits, fixes nothing");
  job = offCar(newJob(0, ["exhaust", "grille", "taillight_left"]), "taillight_right");
  for (const [id, pn] of [["exhaust", "EX-9032"], ["grille", "GR-4150"], ["taillight_left", "TL-3816"]] as const) {
    // the broken one off the car and into the scrap bin
    const binned = binHeld((pick(job, id) as { state: typeof job }).state, 1);
    assert.ok(binned.ok && !binned.complete);
    job = binned.state;
    const fit = install((pick(job, boxOf(pn)) as { state: typeof job }).state, id, 1);
    assert.ok(fit.ok && fit.fixedNow);
    job = fit.state;
  }
  assert.equal(isComplete(job), false, "the right tail light is still off the car");
  const back = install((pick(job, "part:taillight_right") as { state: typeof job }).state, "taillight_right", 7);
  assert.ok(back.ok && back.complete);
  assert.equal(back.state.finishedAt, 7);
});

test("the job card: two complaints of a kind fill in the order fixed, then found, whichever part drew which line", () => {
  let job = newJob(0, ["mirror_right", "exhaust", "mirror_left"]);
  assert.deepEqual(jobCard(job).map((r) => r.complaint), [COMPLAINTS.mirror[0], COMPLAINTS.exhaust[0], COMPLAINTS.mirror[1]]);
  job = markFound(job, "mirror_left");
  assert.deepEqual(jobCard(job).map((r) => [r.status, r.partId]), [["found", "mirror_left"], ["open", null], ["open", null]]);
  assert.deepEqual(jobCard(job, false).map((r) => r.status), ["open", "open", "open"], "the assistant's view: fixed only");
  const fit = install((pick(offCar(job, "mirror_right"), boxOf("MR-4471")) as { state: typeof job }).state, "mirror_right", 1);
  assert.ok(fit.ok);
  assert.deepEqual(jobCard(fit.state).map((r) => [r.status, r.partId]), [["fixed", "mirror_right"], ["open", null], ["found", "mirror_left"]]);
  assert.deepEqual(jobCard(fit.state, false).map((r) => r.status), ["fixed", "open", "open"]);
});

test("reset draws a new job", () => {
  const jobs = [["exhaust", "grille", "fender_front_left"], ["mirror_left", "mirror_right", "taillight_left", "wheel_front_left"]] as PartId[][];
  let n = 0;
  const store = createJobStore(() => 0, () => jobs[n++ % 2]);
  assert.deepEqual(store.snapshot().faults, jobs[0]);
  store.reset();
  assert.deepEqual(store.snapshot().faults, jobs[1]);
  assert.equal(progress(store.snapshot()).total, 4);
});

test("the scrap bin takes only a broken part off the car", () => {
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal((binHeld(job, 0) as { code: string }).code, "nothing_held");
  const spare = pick(job, "box-08");
  assert.ok(spare.ok);
  assert.equal((binHeld(spare.state, 0) as { code: string }).code, "spare");
  const sound = pick(job, "headlamp_front_right");
  assert.ok(sound.ok);
  const refused = binHeld(sound.state, 0);
  assert.ok(!refused.ok && refused.code === "not_broken");
  assert.match(refused.reason, /Front-right headlamp is not broken/);
  const broken = pick(job, "headlamp_front_left");
  assert.ok(broken.ok);
  const binned = binHeld(broken.state, 0);
  assert.ok(binned.ok);
  assert.equal(binned.state.held, null);
  assert.deepEqual(binned.state.binned, ["headlamp_front_left"]);
  assert.ok(!looseBoxes(binned.state).some((b) => b.id.includes("headlamp_front_left")));
  assert.ok(!pick(binned.state, "part:headlamp_front_left").ok, "a binned part stays in the bin");
  // the fault is still to fix: its place is empty and takes the spare
  const fetched = pick(binned.state, "box-08");
  assert.ok(fetched.ok);
  assert.ok(install(fetched.state, "headlamp_front_left", 1).ok);
});

test("a spare goes back only in its own place", () => {
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal((putBack(job, "box-08", 0) as { code: string }).code, "nothing_held");
  const taken = pick(job, "box-06");
  assert.ok(taken.ok);
  assert.deepEqual(taken.state.moved, ["box-06"]);
  assert.equal((putBack(taken.state, "box-08", 0) as { code: string }).code, "not_its_place");
  const back = putBack(taken.state, "box-06", 0);
  assert.ok(back.ok);
  assert.equal(back.state.held, null);
  assert.deepEqual(back.state.moved, []);
  assert.ok(shelfBoxes(back.state).some((b) => b.id === "box-06"));
  const part = pick(job, "headlamp_front_left");
  assert.ok(part.ok);
  assert.equal((putBack(part.state, "box-08", 0) as { code: string }).code, "not_spare");
});

test("the job is done only once cleaned up: the broken part in the scrap bin, the spares back, nothing left about", () => {
  type S = { ok: true; state: ReturnType<typeof newJob> };
  let job = offCar(newJob(0, ["headlamp_front_left"]), "headlamp_front_left");
  assert.deepEqual(toClear(job), ["part:headlamp_front_left"], "the broken one, put down");
  job = (drop((pick(job, "box-07") as S).state) as S).state; // a look-alike, put down
  assert.deepEqual(toClear(job), ["part:headlamp_front_left", "box-07"]);
  const fit = install((pick(job, "box-08") as S).state, "headlamp_front_left", 5);
  assert.ok(fit.ok && fit.fixedNow && !fit.complete, "fixed, not done");
  assert.equal(fit.state.finishedAt, null);
  assert.equal(isComplete(fit.state), false);
  const binned = binHeld((pick(fit.state, "part:headlamp_front_left") as S).state, 6);
  assert.ok(binned.ok && !binned.complete);
  assert.deepEqual(toClear(binned.state), ["box-07"]);
  const back = putBack((pick(binned.state, "box-07") as S).state, "box-07", 9);
  assert.ok(back.ok && back.complete, "the last thing cleared away completes the job");
  assert.equal(back.state.finishedAt, 9);
  assert.equal((pick(back.state, "box-07") as S).state.finishedAt, null, "something taken again: not done");
});
