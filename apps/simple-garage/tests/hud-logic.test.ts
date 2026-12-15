// The HUD's decisions (web/hud/logic.ts): the model, the job card,
//, when looking finds a fault, the scale.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drop, FOUND_DWELL_MS, install, markFound, newJob, pick } from "../shared/job.ts";
import { CLASSIC_FAULTS, offCar } from "./classic.ts";
import { aimPrompt, ARM_REACH, buildModel, cardRows, cleanupCount, FoundTracker, handsPrompt, hudScale, partMark } from "../web/hud/logic.ts";

function fixedLamp() {
  const picked = pick(offCar(newJob(0, CLASSIC_FAULTS), "headlamp_front_left"), "box-08");
  assert.ok(picked.ok);
  const fitted = install(picked.state, "headlamp_front_left", 5);
  assert.ok(fitted.ok);
  return fitted.state;
}

test("the job card lists the complaints; a part is named only once found", () => {
  const open = cardRows(newJob(0, CLASSIC_FAULTS));
  assert.equal(open.length, 4);
  assert.ok(open.every((r) => r.status === "open" && r.part === null));
  assert.equal(open[0].complaint, "It pulls to one side and thumps.");
  const rows = cardRows(markFound(fixedLamp(), "brake_disc_front_right"));
  assert.deepEqual(rows.map((r) => [r.status, r.part]), [["open", null], ["open", null], ["fixed", "Front-left headlamp"], ["found", "Front-right brake disc"]]);
});

test("the model: boxes on the shelf, the box in hand, marks on parts", () => {
  const picked = pick(newJob(0, CLASSIC_FAULTS), "box-02");
  assert.ok(picked.ok);
  const model = buildModel(markFound(picked.state, "brake_disc_front_right"));
  assert.equal(model.held?.partNumber, "WH-1565");
  assert.ok(!model.boxes.has("box-02"));
  assert.equal(partMark(model, "brake_disc_front_right"), "fault found");
  assert.equal(partMark(buildModel(fixedLamp()), "headlamp_front_left"), "fixed");
  assert.equal(partMark(model, "bonnet"), null);
});

test("looking finds a fault after the dwell, close enough, and only once", () => {
  const tracker = new FoundTracker();
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal(tracker.tick(0, job, "wheel_rear_left", 1.5), null);
  assert.equal(tracker.tick(FOUND_DWELL_MS - 1, job, "wheel_rear_left", 1.5), null);
  assert.equal(tracker.tick(FOUND_DWELL_MS, job, "wheel_rear_left", 1.5), "wheel_rear_left");
  assert.equal(tracker.tick(FOUND_DWELL_MS + 100, markFound(job, "wheel_rear_left"), "wheel_rear_left", 1.5), null, "already found");
  // a glance away restarts the dwell
  tracker.tick(5000, job, "brake_disc_front_right", 1.2);
  tracker.tick(5500, job, null, null);
  assert.equal(tracker.tick(6000, job, "brake_disc_front_right", 1.2), null);
  assert.equal(tracker.tick(6000 + FOUND_DWELL_MS, job, "brake_disc_front_right", 1.2), "brake_disc_front_right");
  assert.equal(new FoundTracker().tick(FOUND_DWELL_MS, job, "bonnet", 1) ?? null, null);
  const far = new FoundTracker();
  far.tick(0, job, "mirror_right", 4);
  assert.equal(far.tick(FOUND_DWELL_MS * 3, job, "mirror_right", 4), null, "too far");
});

test("hud scale: 1.15 up to 1280 px, linear to 1.6 at 2560, capped; ?hud overrides", () => {
  assert.equal(hudScale(800), 1.15);
  assert.ok(Math.abs(hudScale(1920) - 1.375) < 1e-9);
  assert.equal(hudScale(5000), 1.6);
  assert.equal(hudScale(1920, "?hud=2"), 2);
  assert.equal(hudScale(1920, "?hud=abc"), hudScale(1920));
});

// ── The hands' prompt ─────────────────────────────────────────────────────

/** A job with the rear-left wheel off the car (its place empty), holding `boxId` if given. */
const wheelOff = () => offCar(newJob(0, CLASSIC_FAULTS), "wheel_rear_left");
const holding = (boxId: string, job = wheelOff()) => {
  const picked = pick(job, boxId);
  assert.ok(picked.ok);
  return buildModel(picked.state);
};
const wheelPlace = (distance: number | null = 1.2, place: "car" | "empty" | "loose" = "empty") => ({ kind: "part", partId: "wheel_rear_left", place, mark: null, distance }) as const;
const box = (boxId: string, what: "wheel" | "lamp", distance: number | null = 1) => ({ kind: "box", boxId, what, distance }) as const;

test("prompt on a box or a spare wheel: click · pick up, by its look (the glasses read no numbers); nothing with full hands", () => {
  const empty = buildModel(newJob(0, CLASSIC_FAULTS));
  assert.deepEqual(handsPrompt(empty, box("box-02", "wheel")), { key: "click", text: "pick up the wheel", detail: null, tone: "go" });
  assert.equal(handsPrompt(empty, box("box-08", "lamp"))!.text, "pick up the lamp");
  assert.equal(handsPrompt(empty, box("box-08", "lamp", ARM_REACH + 1))!.tone, "warn", "too far");
  assert.equal(handsPrompt(holding("box-06"), box("box-08", "lamp")), null, "a click would put down what is in hand");
});

test("prompt on a part on the car: take off with empty hands; with something in hand, take it off first", () => {
  const empty = buildModel(newJob(0, CLASSIC_FAULTS));
  assert.deepEqual(handsPrompt(empty, wheelPlace(1.2, "car")), { key: "click", text: "take off", detail: null, tone: "go" });
  const full = handsPrompt(holding("box-02", newJob(0, CLASSIC_FAULTS)), wheelPlace(1.2, "car"))!;
  assert.equal(full.tone, "stop");
  assert.equal(full.text, "Take the Rear-left wheel off first");
  assert.deepEqual(handsPrompt(buildModel(wheelOff()), wheelPlace(1, "loose")), { key: "click", text: "pick up", detail: null, tone: "go" });
});

test("prompt on an empty place: click · fit with a spare in hand, right or wrong (the fit decides); the original fits back", () => {
  assert.equal(handsPrompt(buildModel(wheelOff()), wheelPlace()), null);
  assert.deepEqual(handsPrompt(holding("box-02"), wheelPlace()), { key: "click", text: "fit WH-1565", detail: null, tone: "go" });
  assert.deepEqual(handsPrompt(holding("box-01"), wheelPlace()), { key: "click", text: "fit WH-1556", detail: null, tone: "go" });
  assert.deepEqual(handsPrompt(holding("box-02"), wheelPlace(ARM_REACH + 1)), { key: null, text: "Step closer to fit it", detail: null, tone: "warn" });
  assert.deepEqual(handsPrompt(holding("part:wheel_rear_left"), wheelPlace()), { key: "click", text: "fit it back", detail: null, tone: "go" });
});

test("no prompt on a part that does not come off, an empty place with empty hands, or the focus lost", () => {
  const model = holding("box-02");
  assert.equal(handsPrompt(model, { kind: "part", partId: "bonnet", place: "car", mark: null, distance: 1 }), null);
  assert.equal(handsPrompt(model, null), null);
  const fixed = buildModel(fixedLamp());
  assert.equal(fixed.held, null);
  assert.equal(handsPrompt(buildModel(wheelOff()), wheelPlace()), null);
});

test("aim prompt: the bin takes broken parts, a spare's place its own spare", () => {
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal(aimPrompt(buildModel(job), { kind: "bin", distance: 1 })?.text, "Scrap bin");
  const spare = pick(job, "box-08");
  assert.ok(spare.ok);
  assert.equal(aimPrompt(buildModel(spare.state), { kind: "bin", distance: 1 })?.tone, "stop");
  const home = aimPrompt(buildModel(spare.state), { kind: "home", boxId: "box-08", distance: 1 });
  assert.equal(home?.key, "click");
  assert.equal(aimPrompt(buildModel(spare.state), { kind: "home", boxId: "box-08", distance: ARM_REACH + 1 })?.key, null);
  assert.equal(aimPrompt(buildModel(spare.state), { kind: "home", boxId: "box-06", distance: 1 })?.tone, "stop");
  // a broken part off the car is found (mark or no mark): a plain click; a good part: a warning
  const off = pick(job, "headlamp_front_left");
  assert.ok(off.ok);
  const broken = aimPrompt(buildModel(off.state), { kind: "bin", distance: 1 });
  assert.equal(broken?.tone, "go");
  assert.match(broken!.text, /bin the Front-left headlamp/);
  assert.equal(aimPrompt(buildModel(off.state), { kind: "bin", distance: ARM_REACH + 1 })?.key, null);
  const good = pick(job, "headlamp_front_right");
  assert.ok(good.ok);
  assert.equal(aimPrompt(buildModel(good.state), { kind: "bin", distance: 1 })?.tone, "warn");
  assert.equal(aimPrompt(buildModel(job), { kind: "home", boxId: "box-08", distance: 1 }), null);
});

test("the job card's clean-up row: how many parts are left to clear away, none once all are", () => {
  const job = newJob(0, CLASSIC_FAULTS);
  assert.equal(cleanupCount(job), null);
  const off = offCar(job, "headlamp_front_left");
  assert.equal(cleanupCount(off), "1 part");
  const taken = pick(off, "box-07");
  assert.ok(taken.ok);
  assert.equal(cleanupCount(taken.state), "1 part", "a spare in hand is not lying about: it may be the one to fit");
  const put = drop(taken.state);
  assert.ok(put.ok);
  assert.equal(cleanupCount(put.state), "2 parts");
});
