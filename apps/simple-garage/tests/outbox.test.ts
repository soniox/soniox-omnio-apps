// The outbox (web/voice/outbox.ts): events to the guide go out at most one per gap, what waits goes out together.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Outbox, RateBudget } from "../web/voice/outbox.ts";

function make(budget = new RateBudget(1000, 60_000), maxLines = 10) {
  let t = 0;
  let pending: (() => void) | null = null;
  const sent: [string, string, ...boolean[]][] = [];
  const box = new Outbox(
    (source, content, urgent) => void sent.push(urgent ? [source, content, true] : [source, content]),
    () => t,
    1000,
    { set: (fn) => ((pending = fn), 1), clear: () => void (pending = null) },
    500,
    budget,
    maxLines,
  );
  const advance = (ms: number) => {
    t += ms;
    const fn = pending;
    pending = null;
    fn?.();
  };
  return { box, sent, advance, waiting: () => pending !== null };
}

test("the first event goes at once; the ones within the gap wait and go out together, system first", () => {
  const { box, sent, advance } = make();
  box.push([{ source: "system", content: "picked A" }]);
  assert.deepEqual(sent, [["system", "picked A"]]);
  box.push([{ source: "user", content: "reset" }]);
  box.push([{ source: "system", content: "picked B" }]);
  box.push([{ source: "system", content: "fitted B" }]);
  assert.equal(sent.length, 1, "nothing more within the gap");
  advance(1000);
  assert.deepEqual(sent.at(-1), ["system", "picked B\nfitted B"]);
  advance(1000);
  assert.deepEqual(sent.at(-1), ["user", "reset"]);
  assert.equal(sent.length, 3);
});

test("clear forgets what waits", () => {
  const { box, sent, advance, waiting } = make();
  box.push([{ source: "system", content: "a" }]);
  box.push([{ source: "system", content: "b" }]);
  assert.ok(waiting());
  box.clear();
  advance(1000);
  assert.deepEqual(sent, [["system", "a"]]);
});

test("nothing goes while the guide speaks; what waited goes together once it has been quiet a moment", () => {
  const { box, sent, advance, waiting } = make();
  box.setHeld(true);
  box.push([{ source: "system", content: "picked A" }]);
  box.push([{ source: "system", content: "fitted A" }]);
  assert.deepEqual(sent, [], "held while speaking");
  assert.ok(!waiting(), "no timer while held");
  advance(5000);
  assert.deepEqual(sent, []);
  box.setHeld(false);
  assert.deepEqual(sent, [], "not the instant it stops");
  box.setHeld(true); // it carries on: another output of the same turn
  advance(500);
  assert.deepEqual(sent, []);
  box.setHeld(false);
  advance(500);
  assert.deepEqual(sent, [["system", "picked A\nfitted A"]]);
});

test("an urgent event (a throw) skips the hold, flagged, and takes what waits from its source along", () => {
  const { box, sent, advance, waiting } = make();
  box.push([{ source: "system", content: "picked A" }]);
  box.setHeld(true);
  box.push([{ source: "system", content: "fitted A" }]);
  box.push([{ source: "user", content: "looked at B" }]);
  box.push([{ source: "system", content: "threw A", urgent: true }]);
  assert.deepEqual(sent, [["system", "picked A"]], "still within the gap");
  advance(1000);
  assert.deepEqual(sent.at(-1), ["system", "fitted A\nthrew A", true], "out while the guide speaks, in one message");
  assert.ok(!waiting(), "the user event waits for the guide to stop");
  box.setHeld(false);
  advance(1000);
  assert.deepEqual(sent.at(-1), ["user", "looked at B"]);
});

test("the same line many times over in one batch goes once, where it last happened", () => {
  const { box, sent, advance } = make();
  box.setHeld(true);
  for (let i = 0; i < 5; i++) box.push([{ source: "system", content: "took the wheel off" }, { source: "system", content: "put the wheel back" }]);
  box.push([{ source: "system", content: "took the wheel off" }]);
  box.setHeld(false);
  advance(1000);
  assert.deepEqual(sent, [["system", "put the wheel back\ntook the wheel off"]]);
});

test("the budget: past its messages per window, events accumulate and go out together when a slot frees", () => {
  const { box, sent, advance } = make(new RateBudget(3, 10_000));
  box.push([{ source: "system", content: "e0" }]);
  for (let i = 1; i <= 2; i++) {
    advance(1000);
    box.push([{ source: "system", content: `e${i}` }]);
  }
  assert.equal(sent.length, 3);
  for (let i = 3; i <= 8; i++) {
    advance(1000);
    box.push([{ source: "system", content: `e${i}` }]);
  }
  assert.equal(sent.length, 3, "the window is full");
  advance(10_000 - 8000); // the first slot frees at 10 s
  assert.deepEqual(sent.at(-1), ["system", "e3\ne4\ne5\ne6\ne7\ne8"]);
  assert.equal(sent.length, 4);
});

test("the budget outlives an outbox: a new one (a new conversation) does not start from a full window", () => {
  const budget = new RateBudget(2, 10_000);
  const a = make(budget);
  a.box.push([{ source: "system", content: "1" }]);
  a.advance(1000);
  a.box.push([{ source: "system", content: "2" }]);
  const b = make(budget); // its clock starts at 0 too: the same moment
  b.box.push([{ source: "system", content: "3" }]);
  assert.deepEqual(b.sent, [], "two already went in this window");
  assert.ok(b.waiting());
});

test("rejected as too fast: the last message goes back in the queue, after a pause that doubles each time", () => {
  const { box, sent, advance } = make(new RateBudget(1000, 60_000, { first: 5000, max: 60_000 }));
  box.push([{ source: "system", content: "picked A" }]);
  box.rejected();
  box.push([{ source: "system", content: "fitted A" }]);
  advance(4000);
  assert.equal(sent.length, 1, "paused");
  advance(1000);
  assert.deepEqual(sent.at(-1), ["system", "picked A\nfitted A"], "sent again, with what came since");
  box.rejected();
  advance(5000);
  assert.equal(sent.length, 2, "the second pause is longer");
  advance(5000);
  assert.deepEqual(sent.at(-1), ["system", "picked A\nfitted A"]);
});

test("a long backlog keeps only its latest lines", () => {
  const { box, sent, advance } = make(undefined, 3);
  box.setHeld(true);
  box.push(["a", "b", "c", "d", "e"].map((content) => ({ source: "system" as const, content })));
  box.setHeld(false);
  advance(1000);
  assert.deepEqual(sent, [["system", "c\nd\ne"]]);
});
