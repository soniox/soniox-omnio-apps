// The guide's annoyance (web/voice/annoyance.ts): up when the technician goes against the job, down when they
// get it right, the same for a part not yet marked whether it is faulty or sound, calm on a new job.
import assert from "node:assert/strict";
import { test } from "node:test";
import { getPart, type PartId } from "../shared/parts.ts";
import { type Annoyance, annoyanceStep, calm, level, MAX_ANNOYANCE, moodWords } from "../web/voice/annoyance.ts";
import { createJobStore, type JobStore } from "../web/job-store.ts";
import { createToolHandlers, ToolFailure, type ToolDeps } from "../web/voice/tools.ts";
import { classic } from "./classic.ts";

/** A classic job whose every event moves the score. */
function play() {
  const store = createJobStore(() => 0, classic);
  let mood: Annoyance = calm();
  store.onEvent((e) => void (mood = annoyanceStep(mood, e)));
  return { store, mood: () => mood };
}

test("a spare nobody asked for, a broken part on the floor, a wrong fit: up; only a broken part off, binned, or the right spare fetched: down", () => {
  const { store, mood } = play();
  store.pick("box-06"); // no fault marked: nobody asked for a spare
  assert.equal(mood().score, 1.5);
  assert.match(mood().recent[0].why, /took a spare off the shelf nobody asked for/);
  store.drop(); // left lying on the floor
  assert.equal(mood().score, 2);
  store.found("headlamp_front_left");
  assert.equal(mood().score, 2, "a fault marked does not calm it");
  store.pick("headlamp_front_left"); // the broken one off
  assert.equal(mood().score, 1);
  store.drop(); // dumped instead of binned
  assert.equal(mood().score, 2.5);
  assert.match(mood().recent[0].why, /dumped the broken Front-left headlamp on the floor instead of in the scrap bin/);
  store.pick("part:headlamp_front_left");
  store.bin();
  assert.equal(mood().score, 1.5);
  store.pick("box-07"); // the fog lamp: not the marked fault's spare
  assert.equal(mood().score, 3);
  store.install("headlamp_front_left"); // refused
  assert.equal(mood().score, 5);
  assert.match(mood().recent[0].why, /tried to fit the wrong part to the Front-left headlamp/);
  store.putBack("box-07");
  assert.equal(mood().score, 3.5, "put back: what taking it added comes off again");
  assert.match(mood().recent[0].why, /put the spare back on the shelf/);
  store.pick("box-08"); // the right spare
  assert.equal(mood().score, 2.5);
  store.install("headlamp_front_left");
  assert.equal(mood().score, 2.5, "a fit does not calm it");
  assert.equal(mood().recent.length, 3, "the latest three");
});

test("anything thrown, a spare in the bin, a fix undone, each idle reminder: up; never above the top or below zero", () => {
  const { store, mood } = play();
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  store.bin();
  assert.equal(mood().score, 0, "never below zero");
  store.pick("box-08");
  store.bin(); // refused: a spare
  assert.equal(mood().score, 2);
  store.install("headlamp_front_left");
  store.pick("headlamp_front_left"); // the new spare back off: the fix undone
  assert.equal(mood().score, 4);
  throwToFloor(store);
  assert.equal(mood().score, 6);
  assert.match(mood().recent[0].why, /threw a brand-new spare on the floor/);
  let m = annoyanceStep(calm(), { type: "idle", seconds: 45 });
  assert.equal(m.score, 1);
  assert.match(m.recent[0].why, /stood about for 45 s and had to be reminded/);
  m = annoyanceStep(m, { type: "idle", seconds: 90 });
  assert.equal(m.score, 2, "every reminder");
  for (let i = 0; i < 10; i++) {
    store.pick(i % 2 ? "box-08" : "box-06");
    throwToFloor(store);
  }
  assert.equal(mood().score, MAX_ANNOYANCE);
  assert.equal(level(mood().score).name, "fuming");
  store.reset();
  assert.deepEqual(mood(), calm(), "a new job starts calm");
});

test("taken off: a broken part calms (mark or no mark), a good part annoys, and so does binning it; a throw counts once, when it lands", () => {
  const off = (id: PartId) => {
    const { store, mood } = play();
    store.pick("box-06"); // +1.5, to have room to calm
    store.drop();
    store.pick(id);
    return { store, mood };
  };
  const broken = off("headlamp_front_left");
  assert.equal(broken.mood().score, 1);
  assert.match(broken.mood().recent[0].why, /pulled the broken Front-left headlamp/);
  const good = off("headlamp_front_right");
  assert.equal(good.mood().score, 3);
  assert.match(good.mood().recent[0].why, /pulled the Front-right headlamp, a good part/);
  good.store.bin(); // refused: not broken
  assert.equal(good.mood().score, 4);
  assert.match(good.mood().recent[0].why, /tried to bin the Front-right headlamp, a good part/);
  // thrown: nothing until it hits the floor, then once, however often it bounces
  const { store, mood } = play();
  store.pick("box-06");
  const before = mood().score;
  store.drop(true);
  assert.equal(mood().score, before, "not yet: in the air");
  store.landed("box-06", true);
  store.landed("box-06", true);
  assert.equal(mood().score, before + 2, "once");
  store.pick("box-06"); // the flag cleared: a new throw counts again
  store.drop(true);
  store.landed("box-06", true);
  assert.equal(mood().score, before + 4);
});

test("the mood in words: the score, the tone, what moved it; no part numbers or box ids", () => {
  assert.match(moodWords(calm()), /^Your annoyance: 0\/10, calm\. Tone: gruff but easy-going; still guiding, never insulting; never the same line or dig twice, new words every time\. Nothing has gone wrong yet\.$/);
  const { store, mood } = play();
  store.pick("box-06");
  throwToFloor(store);
  const words = moodWords(mood());
  assert.match(words, /^Your annoyance: 3\.5\/10, irritated\. Tone: a dry dig now and then/);
  assert.match(words, /Lately \(newest first\): \+2 threw a brand-new spare on the floor; \+1\.5 took a spare/);
  assert.doesNotMatch(words, /box-\d|[A-Z]{2}-\d{4}/);
});

test("raise_annoyance: the guide's own call when it is ignored; minor +1, major +2; the new level and tone back", async () => {
  let mood: Annoyance = calm();
  const calls: string[] = [];
  const tools = createToolHandlers({
    annoy: (why, severity) => {
      calls.push(`${severity}: ${why}`);
      return (mood = annoyanceStep(mood, { type: "ignored", why, severity }));
    },
  } as Partial<ToolDeps> as ToolDeps);
  const first = await tools.raise_annoyance({ ignored: "told to bin the broken disc, left it on the floor" });
  assert.equal(mood.score, 1);
  assert.deepEqual(first, { annoyance: "1/10, calm", tone: "gruff but easy-going", next: "Say it in that tone, one short line, and repeat what they have to do." });
  assert.match(moodWords(mood), /\+1 ignored you: told to bin the broken disc, left it on the floor/);
  const second = (await tools.raise_annoyance({ ignored: "refused  again ", severity: "major" })) as { annoyance: string };
  assert.equal(mood.score, 3);
  assert.equal(second.annoyance, "3/10, irritated");
  assert.deepEqual(calls, ["minor: told to bin the broken disc, left it on the floor", "major: refused again"]);
  assert.throws(() => tools.raise_annoyance({ ignored: " " }), ToolFailure);
});

/** Throw what is in hand; it hits the floor (the physics tells the store: landed). */
function throwToFloor(store: JobStore) {
  const item = store.snapshot().held!;
  store.drop(true);
  store.landed(item, true);
}

test("a spare put back takes off what taking it added, floor time included; nothing for a spare nobody minded, nor for a throw", () => {
  const { store, mood } = play();
  store.pick("box-06"); // +1.5 unasked
  store.drop(); // +0.5 left on the floor
  store.pick("box-06");
  assert.equal(mood().score, 2);
  store.putBack("box-06");
  assert.equal(mood().score, 0);
  assert.deepEqual(mood().owed, {});
  store.found("headlamp_front_left");
  store.pick("headlamp_front_left");
  store.bin();
  store.pick("box-08"); // the right spare: it calmed, nothing owed
  store.putBack("box-08");
  assert.equal(mood().recent[0].why, "fetched the right spare for the Front-left headlamp", "nothing to give back");
  store.pick("box-06"); // +1.5
  throwToFloor(store); // +2, not refunded
  store.pick("box-06");
  store.putBack("box-06");
  assert.equal(mood().score, 2, "only the 1.5 for taking it comes off");
});
