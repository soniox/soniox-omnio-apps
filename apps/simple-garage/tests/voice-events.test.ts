// What the assistant is told without asking (web/voice/events.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobStore, type JobEvent, type JobStore } from "../web/job-store.ts";
import { classic, readyToFit } from "./classic.ts";
import type { PartId } from "../shared/parts.ts";
import { CLEANUP_REMIND_MS, describeIdle, describeJobEvent, floorWords, DWELL_MS, NO_REPLY, EventPolicy, MIN_GAP_MS, MotionPolicy, POSTURE_MS, STOP_MS, type MotionSample } from "../web/voice/events.ts";
import type { FocusView } from "../web/voice/look.ts";

const lamp = (fixed = false): FocusView => ({ kind: "part", partId: "headlamp_front_left", name: "Front-left headlamp", fixed });
const horn: FocusView = { kind: "part", partId: "bonnet", name: "Bonnet", fixed: false };
const box: FocusView = { kind: "box", boxId: "box-06", words: "the Ferrant lamp with the yellow tag, first from the left on the waist-high shelf of the middle rack" };

/** Ticks every 100 ms from `from` to `to` with the same focus; returns the events. */
function hold(policy: EventPolicy, focus: FocusView, from: number, to: number) {
  const out = [];
  for (let t = from; t <= to; t += 100) out.push(...policy.tick(t, focus));
  return out;
}

test("a glance is not news: the focus is told only after the dwell", () => {
  const p = new EventPolicy();
  assert.deepEqual(hold(p, lamp(), 0, DWELL_MS - 100), []);
  assert.deepEqual(hold(p, horn, DWELL_MS, DWELL_MS + 600), []); // moved on before the dwell
  const events = hold(p, horn, DWELL_MS + 700, DWELL_MS * 3);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { source: "user", content: "The technician is looking at the Bonnet (bonnet)." });
});

test("the focus event names the part, and nothing more until it is fixed; the same focus is not told twice", () => {
  const p = new EventPolicy();
  const events = hold(p, lamp(), 0, 6000);
  assert.deepEqual(events, [{ source: "user", content: "The technician is looking at the Front-left headlamp (headlamp_front_left)." }]);
  assert.deepEqual(hold(p, null, 6100, 7000), []);
  assert.deepEqual(hold(p, lamp(), 7100, 12000), [], "looked away and back: nothing new");
  const q = new EventPolicy();
  assert.deepEqual(hold(q, lamp(true), 0, 3000), [{ source: "user", content: "The technician is looking at the Front-left headlamp (headlamp_front_left). It is fixed." }]);
});

test("rate limit: a quick tour of parts sends at most one gaze event per gap, and only the latest", () => {
  const p = new EventPolicy();
  const events = [...hold(p, horn, 0, 1300), ...hold(p, lamp(), 1400, 2700)];
  assert.equal(events.length, 1, "the headlamp waits for the gap");
  const later = hold(p, lamp(), 2800, 1300 + MIN_GAP_MS + 200);
  assert.equal(later.length, 1);
  assert.match(later[0].content, /Front-left headlamp/);
});

test("a box or wheel in focus is told by its look and place, never its label", () => {
  const p = new EventPolicy();
  const events = hold(p, box, 0, 3000);
  assert.deepEqual(events, [{ source: "user", content: "The technician is looking at the Ferrant lamp with the yellow tag, first from the left on the waist-high shelf of the middle rack (box-06)." }]);
  assert.deepEqual(hold(p, box, 3100, 9000), []);
});

// ── The job ───────────────────────────────────────────────────────────────

function playJob() {
  let t = 1000;
  const store = createJobStore(() => t, classic);
  const told: string[] = [];
  store.onEvent((e: JobEvent) => {
    const out = describeJobEvent(e);
    if (out) {
      assert.equal(out.source, "system");
      told.push(out.content);
    }
  });
  return { store, told, at: (ms: number) => void (t = ms) };
}

test("the job in words: only picks and fits; a fault marked shows in the pick, taken by look and place or by name, refused with what to do, fitted with the progress and the next step, and a job well done at the end", () => {
  const { store, told, at } = playJob();
  store.pick("box-07"); // before anything is marked: nothing to say about it
  assert.match(told.at(-1)!, /^Done by the technician: picked up the Brandt lamp .*\(box-07\)\. It is in their hand\. No reply needed\.$/);
  store.drop();
  store.found("headlamp_front_left");
  assert.match(told.at(-1)!, /^The glasses just marked the Front-left headlamp \(headlamp_front_left\) as faulty\. Its spare is .*\(box-08\)\. Acknowledge it in one short line and tell them the next step: take it off the car, then fetch the spare\.$/);
  store.pick("box-06"); // HL-2739, a look-alike
  assert.equal(
    told.at(-1),
    "Done by the technician: picked up the Ferrant lamp with the yellow tag that stood first from the left on the waist-high shelf of the middle rack (box-06). It is in their hand. It is not the spare for the faults marked so far (Front-left headlamp). Tell them to put it back in its place (a click on its outline there); the spare they need is the Ferrant lamp with the yellow tag on the waist-high shelf of the middle rack (box-08).",
  );
  store.install("headlamp_front_left");
  assert.equal(
    told.at(-1),
    "Problem: the technician tried to fit the Ferrant lamp with the yellow tag that stood first from the left on the waist-high shelf of the middle rack (box-06) to the Front-left headlamp (headlamp_front_left), and it was refused: the Front-left headlamp is still on the car: it has to come off first. Tell them to put down what they hold and take the Front-left headlamp off. It is still in their hand.",
  );
  const n = told.length;
  throwToFloor(store);
  assert.equal(told.length, n + 1, "thrown: told at once");
  assert.match(told.at(-1)!, /^Done by the technician: threw the Ferrant lamp .*\(box-06\); it lies on the floor\. Your annoyance has gone up \(state "annoyance"\): react now, angrier, in one short line \(never insulting\), and tell them to pick it up and put it back in its place/);
  store.pick("headlamp_front_left");
  assert.match(told.at(-1)!, /^Done by the technician: took the Front-left headlamp \(headlamp_front_left\), off the car \(the faulty one\)\. It is in their hand\. Its spare is .*\(box-08\)\. In one short sentence of your own: it goes in the scrap bin/);
  const m = told.length;
  store.drop();
  assert.equal(told.length, m, "put down: no event");
  store.pick("box-06");
  assert.match(told.at(-1)!, /picked up the Ferrant lamp .*\(box-06\) again, from where they had put it down\./);
  store.install("headlamp_front_left");
  assert.match(told.at(-1)!, /refused: the spare does not match the Front-left headlamp's part number\. Tell them to put it down: the right spare is .*\(box-08\)\. It is still in their hand\./);
  store.drop();
  store.pick("box-08");
  assert.match(told.at(-1)!, /It is the right spare for the Front-left headlamp \(headlamp_front_left\)\. Tell them to fit it to the Front-left headlamp's place\.$/);
  store.install("headlamp_front_left");
  assert.equal(
    told.at(-1),
    'The technician fitted the spare in their hand to the Front-left headlamp (headlamp_front_left): it is fixed. 1 fixed, 3 complaints still open. Next complaint: "It pulls to one side and thumps.": walk round the car and look at each tyre. Tell the technician the progress and the next step in one or two short sentences.',
  );
  for (const [box, part] of [["box-02", "wheel_rear_left"], ["box-05", "mirror_right"]] as const) {
    readyToFit(store, part, box);
    store.install(part);
  }
  assert.match(told.at(-1)!, /: it is fixed\. 3 fixed, 1 complaint still open\. Next complaint: "It grinds when I brake\.": crouch at each front wheel/);
  readyToFit(store, "brake_disc_front_right", "box-10");
  at(1000 + 125_000);
  store.install("brake_disc_front_right");
  // all fixed, but the broken headlamp lies on the floor and two lamps are off the shelf: not done yet
  assert.match(
    told.at(-1)!,
    /^The technician fitted the spare in their hand to the Front-right brake disc \(brake_disc_front_right\): it is fixed\. All 4 complaints are fixed, but the job is not done until the garage is cleaned up: the broken Front-left headlamp \(headlamp_front_left\) into the scrap bin by the right wall; the Ferrant lamp .*\(box-06\) back in its place; the Brandt lamp .*\(box-07\) back in its place\. Tell them, in your own words\.$/,
  );
  assert.equal(store.snapshot().finishedAt, null);
  store.pick("part:headlamp_front_left");
  const k = told.length;
  assert.ok(store.bin().ok);
  store.pick("box-06");
  assert.ok(store.putBack("box-06").ok);
  assert.equal(told.length, k + 1, "binned and put back before the last: not told; the pick is");
  store.pick("box-07");
  at(1000 + 150_000);
  const last = store.putBack("box-07");
  assert.ok(last.ok && last.complete);
  assert.match(
    told.at(-1)!,
    /^The technician put the Brandt lamp .*\(box-07\) back in its place: the garage is clean\. All 4 complaints are fixed, nothing is off the car and nothing is left lying about: the job is complete in 2 min 30 s\. Tell the technician it is a job well done\.$/,
  );
});

test("a fit with nothing in hand, or where nothing fits, is not told; a part still on the car is refused alike", () => {
  const { store, told } = playJob();
  store.install("bonnet");
  assert.equal(told.length, 0);
  store.pick("box-01");
  const n = told.length;
  store.install("bonnet");
  assert.equal(told.length, n, "the bonnet takes no spare");
  store.install("wheel_front_left");
  assert.match(told.at(-1)!, /refused: the Front-left wheel is still on the car: it has to come off first\. Tell them to put down what they hold and take the Front-left wheel off\. It is still in their hand\./);
  assert.ok(told.every((t) => !t.includes(NO_REPLY) || t.startsWith("Done by") || t.endsWith(NO_REPLY)));
});

test("reset forgets what was told, so the focus is told again", () => {
  const p = new EventPolicy();
  assert.equal(hold(p, horn, 0, 2000).length, 1);
  const reset = p.reset(2100, ["It grinds when I brake."], "crouch at each front wheel and look through the spokes at the brake disc");
  assert.equal(reset.length, 1);
  assert.equal(reset[0].source, "user");
  assert.match(reset[0].content, /reset.*"It grinds when I brake\." Tell the technician where to start: the first complaint, so crouch at each front wheel/);
  assert.equal(hold(p, horn, 2200, 4000).length, 1);
});

// ── Motion ────────────────────────────────────────────────────────────────

const AT_CAR = { x: 0, z: 2 };
const AT_SHELF = { x: -2.4, z: -3.6 };
const still = (at: { x: number; z: number }, crouching = false): MotionSample => ({ crouching, moving: false, ...at });

/** Samples every 100 ms with `s` from `from` to `to`; returns the events. */
function motion(p: MotionPolicy, s: MotionSample, from: number, to: number) {
  const out = [];
  for (let t = from; t <= to; t += 100) out.push(...p.sample(t, s));
  return out;
}

test("posture: told once it has held for half a second", () => {
  const p = new MotionPolicy();
  assert.deepEqual(p.sample(0, still(AT_CAR)), [], "the first sample is only the starting point");
  assert.deepEqual(motion(p, still(AT_CAR, true), 100, 100 + POSTURE_MS - 200), [], "a flicker is not news");
  assert.deepEqual(motion(p, still(AT_CAR), 500, 900), [], "back up before it held: nothing, and no 'stood up'");
  assert.deepEqual(motion(p, still(AT_CAR, true), 1000, 2000), [{ type: "crouch", crouching: true, at: 1500 }]);
  assert.deepEqual(motion(p, still(AT_CAR, false), 2100, 3000), [{ type: "crouch", crouching: false, at: 2600 }]);
});

test("walking: one event, when they stop and stay put after at least 1.5 m, saying where they stand", () => {
  const p = new MotionPolicy();
  p.sample(0, still(AT_CAR));
  let t = 100;
  const out = [];
  // Walk 5 m towards the shelf in 2 s, 'moving' all the way: nothing while walking.
  for (let i = 1; i <= 20; i++, t += 100) {
    out.push(...p.sample(t, { crouching: false, moving: true, x: AT_CAR.x + ((AT_SHELF.x - AT_CAR.x) * i) / 20, z: AT_CAR.z + ((AT_SHELF.z - AT_CAR.z) * i) / 20 }));
  }
  assert.deepEqual(out, []);
  // Stopped for just under a second: still nothing; then it is told, once.
  assert.deepEqual(motion(p, still(AT_SHELF), t, t + STOP_MS - 200), []);
  const told = motion(p, still(AT_SHELF), t + STOP_MS - 100, t + 3000);
  assert.deepEqual(told, [{ type: "walk", place: "at the parts shelf, in front of the middle rack", at: t + STOP_MS }]);
});

test("a stop and go is one walk; a shuffled step, or ending where they began, is nothing", () => {
  const p = new MotionPolicy();
  p.sample(0, still(AT_CAR));
  // Two steps (0.4 m): a shuffle.
  p.sample(100, { crouching: false, moving: true, x: AT_CAR.x + 0.2, z: AT_CAR.z });
  p.sample(200, { crouching: false, moving: true, x: AT_CAR.x + 0.4, z: AT_CAR.z });
  assert.deepEqual(motion(p, still({ x: AT_CAR.x + 0.4, z: AT_CAR.z }), 300, 3000), []);
  // A pause of half a second in the middle of a walk does not split it.
  const mid = { x: -1, z: -1 };
  p.sample(3100, { crouching: false, moving: true, x: 0.4, z: 1 });
  motion(p, still(mid), 3200, 3600);
  p.sample(3700, { crouching: false, moving: true, x: mid.x, z: mid.z });
  const out = motion(p, still(AT_SHELF), 3800, 6000);
  assert.equal(out.length, 1, "told once, for the whole walk");
  // Walking on and coming back to the same place: nothing new to say.
  p.sample(6100, { crouching: false, moving: true, x: -1, z: -3 });
  assert.deepEqual(motion(p, still(AT_SHELF), 6200, 8000), []);
});

test("motion events reach the HUD log as plain facts", () => {
  const p = new MotionPolicy();
  p.sample(0, still(AT_CAR));
  p.sample(100, { crouching: false, moving: true, x: AT_SHELF.x, z: AT_SHELF.z });
  assert.deepEqual(motion(p, still(AT_SHELF), 200, 200 + STOP_MS), [{ type: "walk", place: "at the parts shelf, in front of the middle rack", at: 200 + STOP_MS }]);
  assert.deepEqual(motion(p, still(AT_SHELF, true), 1300, 1900), [{ type: "crouch", crouching: true, at: 1800 }]);
});

test("idle: the next step, naming only a marked fault, and no part number", () => {
  const { store } = playJob();
  const open = describeIdle(store.snapshot(), 45);
  assert.equal(open.source, "system");
  assert.match(open.content, /^Nothing has happened for 45 s: the technician may be stuck\. The next complaint: "It pulls to one side and thumps\.": walk round the car and look at each tyre\. Do not point/);
  store.found("headlamp_front_left");
  assert.match(describeIdle(store.snapshot(), 50).content, /The Front-left headlamp \(headlamp_front_left\) is marked faulty and still on the car: take it off\. point_at the headlamp_front_left\./);
  store.pick("headlamp_front_left");
  assert.match(describeIdle(store.snapshot(), 50).content, /They hold the broken Front-left headlamp: it goes in the scrap bin.*\(box-08\)\. point_at the spare\./);
  store.bin();
  assert.match(describeIdle(store.snapshot(), 50).content, /is off: its spare is .*\(box-08\)\. point_at the spare\./);
  store.pick("box-08");
  assert.match(describeIdle(store.snapshot(), 50).content, /They hold the right spare for the Front-left headlamp/);
  for (const n of ["HL-2793", "HL-2739"]) assert.ok(!describeIdle(store.snapshot(), 50).content.includes(n));
});

test("binned and put back: no events (only picks and fits are told)", () => {
  const { store, told } = playJob();
  store.pick("box-06");
  const n = told.length;
  store.putBack("box-06");
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  const m = told.length;
  store.bin();
  assert.equal(told.length, m);
  assert.equal(n, m - 2, "the fault found and the pick");
});

test("a throw is told when it lands, urgent, once per landing; the broken part to the bin, a good part back on the car", () => {
  const throwIt = (id: PartId) => {
    const store = createJobStore(() => 0, classic);
    store.pick(id);
    const out: NonNullable<ReturnType<typeof describeJobEvent>>[] = [];
    store.onEvent((e) => {
      const d = describeJobEvent(e);
      if (d) out.push(d);
    });
    store.drop(true);
    assert.equal(out.length, 0, "nothing while it flies");
    store.landed(`part:${id}`, true);
    store.landed(`part:${id}`, true); // a bounce: flagged already
    assert.equal(out.length, 1);
    return out[0];
  };
  const broken = throwIt("headlamp_front_left");
  assert.equal(broken.urgent, true);
  assert.match(broken.content, /^Done by the technician: threw the Front-left headlamp .*; it lies on the floor\. .*tell them to put it in the scrap bin by the right wall: it is broken\.$/);
  assert.match(throwIt("headlamp_front_right").content, /tell them to pick it up and put it back on the car: it is a good part\.$/);
  // put down, not thrown: it lands with no event
  const store = createJobStore(() => 0, classic);
  const told: unknown[] = [];
  store.onEvent((e) => void (describeJobEvent(e) && told.push(e)));
  store.pick("box-06");
  const n = told.length;
  store.drop();
  store.landed("box-06", false);
  assert.equal(told.length, n);
  assert.deepEqual(store.snapshot().floor, ["box-06"]);
  // the same throw twice is told twice when the dice say so (the first always; later ones now and then)
  const policy = new EventPolicy(DWELL_MS, MIN_GAP_MS, () => 0);
  const s2 = createJobStore(() => 0, classic);
  const sent: { urgent?: boolean }[] = [];
  s2.onEvent((e) => void sent.push(...policy.job(0, e)));
  for (let k = 0; k < 2; k++) {
    s2.pick("box-06");
    throwToFloor(s2);
  }
  assert.equal(sent.filter((e) => e.urgent).length, 2);
});

test("the floor: flagged once on landing, cleared on pick-up; the count in words; at the limit, cleaning up comes first", () => {
  const store = createJobStore(() => 0, classic);
  const policy = new EventPolicy();
  const sent: string[] = [];
  store.onEvent((e) => void sent.push(...policy.job(0, e).map((x) => x.content)));
  assert.equal(floorWords(store.snapshot()), "Nothing lies on the floor.");
  store.landed("box-06", false); // still on the shelf: not lying anywhere
  assert.deepEqual(store.snapshot().floor, []);
  for (const box of ["box-06", "box-07"]) {
    store.pick(box);
    store.drop();
    store.landed(box, false);
  }
  assert.match(floorWords(store.snapshot()), /^2 on the floor: the Ferrant lamp .*\(box-06\); the Brandt lamp .*\(box-07\)\.$/);
  assert.ok(!sent.some((t) => /lie on the garage floor/.test(t)));
  store.pick("box-04");
  store.drop();
  store.landed("box-04", false);
  assert.match(floorWords(store.snapshot()), /^3 on the floor: .* Too many\. From now on, until fewer than 3 are left: the floor first\./);
  assert.match(sent.at(-1)!, /^3 things lie on the garage floor now\. From now on/);
  const n = sent.length;
  store.pick("box-04"); // off the floor: the flag cleared
  assert.deepEqual(store.snapshot().floor, ["box-06", "box-07"]);
  store.drop();
  store.landed("box-04", false);
  assert.match(sent.at(-1)!, /^3 things lie on the garage floor now/, "told again each time it gets back to the limit");
  assert.ok(sent.length > n);
  assert.match(describeIdle(store.snapshot(), 45).content, /3 things still lie on the floor\. Tell them in one short sentence to clean up first/);
  store.reset();
  assert.deepEqual(store.snapshot().floor, []);
});

test("a fault found: by sight or confirmed by name, acknowledged with its spare and the next step; never twice", () => {
  const { store, told } = playJob();
  store.found("mirror_right", "voice");
  assert.match(told.at(-1)!, /^The glasses confirmed the Right wing mirror \(mirror_right\) the technician named: it is faulty\. Its spare is .*\(box-05\)\./);
  const n = told.length;
  store.found("mirror_right");
  store.found("bonnet" as PartId); // not a fault: nothing marked, nothing told
  assert.equal(told.length, n);
  store.pick("headlamp_front_left"); // off before the glasses marked it: in hand it is found
  assert.match(told.at(-1)!, /\(the faulty one\)\. It is in their hand\. Its spare is .*\(box-08\)\. In one short sentence of your own: it goes in the scrap bin/);
  const m = told.length;
  store.drop();
  store.found("headlamp_front_left"); // found already: nothing more
  assert.equal(told.length, m);
  for (const t of told) assert.doesNotMatch(t, /[A-Z]{2}-\d{4}/);
});

/** Throw what is in hand; it hits the floor (the physics tells the store: landed). */
function throwToFloor(store: JobStore) {
  const item = store.snapshot().held!;
  store.drop(true);
  store.landed(item, true);
}

test("the first throw always gets a reaction, later ones now and then (never counted aloud); a new conversation starts over", () => {
  const store = createJobStore(() => 0, classic);
  const rolls = [0.9, 0.2, 0.7, 0.1];
  let policy = new EventPolicy(DWELL_MS, MIN_GAP_MS, () => rolls.shift() ?? 0);
  const sent: { content: string; urgent?: boolean }[] = [];
  store.onEvent((e) => sent.push(...policy.job(0, e)));
  const throwIt = () => {
    store.pick("box-06");
    store.drop(true);
    store.landed("box-06", true);
  };
  for (let i = 0; i < 5; i++) throwIt();
  // the first always; then 0.9 no, 0.2 yes, 0.7 no, 0.1 yes (THROW_REMARK_CHANCE 0.5)
  const throws = sent.filter((e) => e.urgent);
  assert.equal(throws.length, 3);
  for (const t of throws) assert.doesNotMatch(t.content, /number|\d+(st|nd|rd|th) /);
  policy = new EventPolicy(DWELL_MS, MIN_GAP_MS, () => 0.99);
  sent.length = 0;
  throwIt();
  assert.equal(sent.filter((e) => e.urgent).length, 1, "the first of a new conversation");
});

test("the same thing again gets a fresh angle each time, never a count; a reset starts over", () => {
  const store = createJobStore(() => 0, classic);
  const policy = new EventPolicy();
  const said: string[] = [];
  store.onEvent((e) => said.push(...policy.job(0, e).map((o) => o.content)));
  for (let i = 0; i < 3; i++) {
    store.pick("wheel_front_right"); // a good part off the car
    store.install("wheel_front_right"); // back on
  }
  const offs = said.filter((c) => c.includes("took the Front-right wheel"));
  assert.equal(offs.length, 3);
  assert.doesNotMatch(offs[0], /did this before/);
  assert.match(offs[1], /They did this before: say it a new way, with a sarcastic dig; not a word of what you said last time, and no count\./);
  assert.match(offs[2], /this time a weary sigh/);
  for (const c of offs) assert.doesNotMatch(c, /\b(twice|three times|\d+ times)\b/);
  policy.reset(0);
  said.length = 0;
  store.pick("wheel_front_right");
  assert.doesNotMatch(said[0], /did this before/);
});

test("clean-up: while they do something else the guide is reminded now and then, with what it is told or on its own", () => {
  let t = 1000;
  const store = createJobStore(() => t, classic);
  const p = new EventPolicy();
  const told: string[] = [];
  store.onEvent((e: JobEvent) => told.push(...p.job(t, e).map((o) => o.content)));
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  assert.doesNotMatch(told.at(-1)!, /still have to clean up/, "in hand: nothing to remind of yet");
  store.drop();
  t += 1000;
  store.pick("box-07");
  assert.match(told.at(-1)!, /^Done by the technician: picked up the Brandt lamp .*\. It is in their hand\..* Also remind them, in passing and in your own words, that they still have to clean up: the broken Front-left headlamp \(headlamp_front_left\) into the scrap bin by the right wall\.$/);
  assert.equal(p.cleanupReminder(t + 5000, store.snapshot()), null, "just reminded");
  store.drop();
  t += 1000;
  store.pick("box-07");
  assert.doesNotMatch(told.at(-1)!, /clean up/, "not every time");
  store.drop();
  t += CLEANUP_REMIND_MS;
  const alone = p.cleanupReminder(t, store.snapshot());
  assert.match(alone!.content, /^The technician has not cleaned up yet: the broken Front-left headlamp \(headlamp_front_left\) into the scrap bin by the right wall; the Brandt lamp .*\(box-07\) back in its place\. The job is not done until they have\./);
  assert.equal(p.cleanupReminder(t + 1000, store.snapshot()), null);
  // a new job forgets when the last reminder was
  p.reset(t + 2000);
  store.reset();
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  store.drop();
  assert.ok(p.cleanupReminder(t + 3000, store.snapshot()));
});

test("idle: a broken part left lying about comes first, it goes in the scrap bin", () => {
  const { store } = playJob();
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  store.drop();
  assert.match(describeIdle(store.snapshot(), 45).content, /^Nothing has happened for 45 s\. The broken Front-left headlamp \(headlamp_front_left\) still lies about: it goes in the scrap bin by the right wall before anything else\./);
  store.pick("part:headlamp_front_left");
  store.bin();
  assert.doesNotMatch(describeIdle(store.snapshot(), 45).content, /still lies about/);
});
