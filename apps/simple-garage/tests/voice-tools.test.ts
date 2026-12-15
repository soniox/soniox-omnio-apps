// The assistant's tool handlers (web/voice/tools.ts), against the real job store.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PartId } from "../shared/parts.ts";
import { describeJobEvent } from "../web/voice/events.ts";
import { createJobStore, type JobEvent } from "../web/job-store.ts";
import { classic, readyToFit } from "./classic.ts";
import type { PointTarget } from "../web/voice/bridge.ts";
import { createToolHandlers, ToolFailure } from "../web/voice/tools.ts";

function make() {
  let t = 0;
  const store = createJobStore(() => t, classic);
  const pointers: PointTarget[] = [];
  let reported: PartId[] = [];
  const tools = createToolHandlers({
    job: () => store.snapshot(),
    report: (id) => {
      if (!reported.includes(id)) reported = [...reported, id];
      store.found(id, "voice");
    },
    reported: () => reported,
    now: () => t,
    look: () => ({ focus: null }),
    point: (target) => {
      if (target.kind === "box" && !store.snapshot().held && !/^box-(0[1-9]|1[01])$/.test(target.boxId)) return null;
      pointers.push(target);
      return { inView: false, direction: "to your left" };
    },
    clearPointers: () => pointers.splice(0).length,
  });
  return { store, tools, pointers, at: (ms: number) => void (t = ms) };
}

test("check_part_number: the spare, where it is, and the look-alikes one misread away", async () => {
  const { tools, store } = make();
  assert.deepEqual(await tools.check_part_number({ partNumber: "hl 2793" }), {
    part_number: "HL-2793",
    spare: { part_number: "HL-2793", name: "Headlamp unit, left-hand", where: "the Ferrant lamp with the yellow tag, third from the left on the waist-high shelf of the middle rack", box_id: "box-08" },
    one_misread_away: [
      { part_number: "HL-2739", name: "Headlamp unit, right-hand", where: "the Ferrant lamp with the yellow tag, first from the left on the waist-high shelf of the middle rack", box_id: "box-06" },
      { part_number: "HL-7293", name: "Fog lamp unit, left-hand", where: "the Brandt lamp with the black tag, second from the left on the waist-high shelf of the middle rack", box_id: "box-07" },
    ],
  });
  const unknown = (await tools.check_part_number({ partNumber: "HL-Z793" })) as any;
  assert.equal(unknown.spare, "no spare with this part number");
  assert.deepEqual(unknown.one_misread_away.map((s: any) => s.part_number), ["HL-2793"]);
  readyToFit(store, "headlamp_front_left", "box-08");
  assert.equal(((await tools.check_part_number({ partNumber: "HL-2793" })) as any).spare.where, "in the technician's hand");
  store.drop();
  assert.deepEqual(((await tools.check_part_number({ partNumber: "HL-2793" })) as any).spare, {
    part_number: "HL-2793",
    name: "Headlamp unit, left-hand",
    where: "taken off the shelf and put down somewhere in the garage",
    box_id: "box-08",
  });
  store.pick("box-08");
  store.install("headlamp_front_left");
  assert.equal(((await tools.check_part_number({ partNumber: "HL-2793" })) as any).spare.where, "fitted to the car");
  await assert.rejects(async () => tools.check_part_number({}), ToolFailure);
});

test("job_status: the complaints, open, marked (with the spare) or fixed, the parts reported, what is in hand (no number), the time", async () => {
  const { tools, store, at } = make();
  store.found("brake_disc_front_right"); // by gaze: marked, so the guide knows it
  await tools.report_fault({ partId: "bonnet" });
  await tools.report_fault({ partId: "headlamp_front_left" });
  store.pick("box-06");
  at(95_000);
  const status = (await tools.job_status({})) as any;
  assert.equal(status.fixed, "0 of 4");
  assert.deepEqual(status.reported_by_the_technician, ["Bonnet", "Front-left headlamp"]);
  assert.equal(status.in_hand, "the Ferrant lamp with the yellow tag that stood first from the left on the waist-high shelf of the middle rack (box-06)");
  assert.equal(status.time, "1 min 35 s so far");
  assert.deepEqual(status.complaints.map((c: any) => c.status), ["open", "open", "marked faulty by the glasses: Front-left headlamp", "marked faulty by the glasses: Front-right brake disc"]);
  assert.match(status.complaints[3].spare.where, /^the .* on the waist-high shelf of the right rack$/);
  assert.equal(status.complaints[0].spare, undefined, "an open complaint says nothing of a part");
  store.drop();
  readyToFit(store, "headlamp_front_left", "box-08");
  store.install("headlamp_front_left");
  const after = (await tools.job_status({})) as any;
  assert.equal(after.complaints[2].status, "fixed: Front-left headlamp");
  assert.deepEqual(after.reported_by_the_technician, ["Bonnet"], "a fixed part is listed as fixed, not as reported");
  assert.equal(after.in_hand, "nothing");
});

test("point_at, clear_pointers", async () => {
  const { tools, pointers } = make();
  assert.deepEqual(await tools.point_at({ partId: "brake_disc_front_right" }), { pointing_at: "Front-right brake disc", in_view: false, direction: "to your left" });
  assert.deepEqual(await tools.point_at({ boxId: "box-08", label: "oil filter" }), { pointing_at: "oil filter", in_view: false, direction: "to your left" });
  await assert.rejects(async () => tools.point_at({ partId: "brake_disc_front_right", boxId: "box-08" }), /exactly one/);
  await assert.rejects(async () => tools.point_at({ boxId: "box-99" }), /not on the shelf/);
  assert.deepEqual(await tools.point_at({ partNumber: "wh 1565" }), { pointing_at: "this one", in_view: false, direction: "to your left" });
  assert.deepEqual(pointers.at(-1), { kind: "box", boxId: "box-02" });
  await assert.rejects(async () => tools.point_at({ partNumber: "WH-9999" }), /no spare WH-9999/);
  await assert.rejects(async () => tools.point_at({ partNumber: "WH-1565", partId: "wheel_rear_left" }), /exactly one/);
  assert.equal(pointers.length, 3);
  assert.deepEqual(await tools.clear_pointers({}), { cleared: 3 });
});

test("a spare's place in words follows the boxes still there", async () => {
  const { tools, store } = make();
  const wheel = (n: string) => (tools.check_part_number({ partNumber: n }) as any).spare.where;
  assert.equal(wheel("WH-1565"), "the Kestrel wheel, second from the left in the wheel stand right of the shelf");
  store.pick("box-01");
  assert.equal(wheel("WH-1565"), "the Kestrel wheel, first from the left in the wheel stand right of the shelf");
  assert.equal(wheel("WH-1556"), "in the technician's hand");
  assert.doesNotMatch(JSON.stringify(tools.check_part_number({ partNumber: "MR-4471" })), /S\d[A-D]-\d|slot/);
});

test("report_fault: the same note for any part; a fault is marked found (for the HUD), a sound part changes nothing; an unknown id fails", async () => {
  const { tools, store } = make();
  const events: JobEvent[] = [];
  store.onEvent((e) => events.push(e));
  assert.deepEqual(await tools.report_fault({ partId: "headlamp_front_left" }), {
    noted: "the technician reports the Front-left headlamp as faulty",
    next: "If the glasses confirm it, an event tells you, with where its spare is.",
  });
  assert.deepEqual(store.snapshot().found, ["headlamp_front_left"]);
  assert.deepEqual(events.map((e) => e.type === "found" && e.by), ["voice"]);
  assert.match(describeJobEvent(events[0])!.content, /^The glasses confirmed the Front-left headlamp \(headlamp_front_left\) the technician named: it is faulty\. .*Acknowledge it/, "the confirmation is told");
  assert.deepEqual(await tools.report_fault({ partId: "headlamp_front_right" }), {
    noted: "the technician reports the Front-right headlamp as faulty",
    next: "If the glasses confirm it, an event tells you, with where its spare is.",
  });
  assert.deepEqual(store.snapshot().found, ["headlamp_front_left"], "a sound part: nothing marked");
  assert.deepEqual(await tools.report_fault({ partId: "headlamp_front_left" }), { noted: "the technician reports the Front-left headlamp as faulty", next: "If the glasses confirm it, an event tells you, with where its spare is." }, "again: the same");
  readyToFit(store, "wheel_rear_left", "box-02");
  store.install("wheel_rear_left");
  assert.deepEqual(await tools.report_fault({ partId: "wheel_rear_left" }), { part: "Rear-left wheel", note: "Already fixed." });
  await assert.rejects(async () => tools.report_fault({ partId: "tyre_left" }), ToolFailure);
  await assert.rejects(async () => tools.report_fault({}), /no part ""/);
});
