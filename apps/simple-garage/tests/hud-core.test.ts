// The HUD's gaze focus: a dwell before it counts, surviving short gaps, switching after a dwell; boxes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HudCore, type HudEvent } from "../web/hud/core.ts";

const make = () => {
  const core = new HudCore((id) => (id === "box-06" ? "shelf" : null));
  const events: HudEvent[] = [];
  core.subscribe((e) => events.push(e));
  return { core, events };
};
/** Run `gaze` every 16 ms for `ms`. */
const gazeFor = (core: HudCore, t: number, ms: number, part: "headlamp_front_left" | "door_right" | null, stock: string | null = null) => {
  for (let i = 0; i <= ms; i += 16) core.updateGaze(t + i, part, stock);
  return t + ms;
};

test("focus needs a dwell, survives gaps, switches after a dwell", () => {
  const { core, events } = make();
  gazeFor(core, 0, 200, "headlamp_front_left");
  assert.equal(core.focused, null);
  gazeFor(core, 216, 100, "headlamp_front_left");
  assert.equal(core.focused, "headlamp_front_left");
  assert.deepEqual(events.map((e) => e.type), ["gaze_part"]);
  // a 400 ms gap does not drop it, and re-entering emits nothing new
  gazeFor(core, 400, 400, null);
  assert.equal(core.focused, "headlamp_front_left");
  gazeFor(core, 800, 100, "headlamp_front_left");
  assert.equal(events.length, 1);
  // a brief look at another part does not steal it
  gazeFor(core, 1000, 100, "door_right");
  assert.equal(core.focused, "headlamp_front_left");
  // a dwell does
  gazeFor(core, 1100, 300, "door_right");
  assert.equal(core.focused, "door_right");
  assert.equal(events.length, 2);
  // away for 600 ms drops it
  gazeFor(core, 1500, 700, null);
  assert.equal(core.focused, null);
});

test("a box comes into focus the same way, with where it is; reset forgets the focus", () => {
  const { core, events } = make();
  gazeFor(core, 0, 300, null, "box-06");
  assert.equal(core.focusedStock, "box-06");
  assert.equal(core.focused, null);
  assert.deepEqual(events.at(-1), { type: "gaze_stock", stockId: "box-06", location: "shelf", at: 256 });
  core.reset();
  assert.equal(core.focusedStock, null);
  assert.equal(core.dwelling, false);
});
