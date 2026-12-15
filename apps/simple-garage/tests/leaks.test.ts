// The guide knows the job card's complaints and what the technician says and
// does, and which part is faulty once it is found: marked by the glasses (by
// gaze, or confirmed when reported) or taken off the car (in hand, a faulty part
// is found, mark or no mark: the glasses' mark is only a help). Nothing that
// reaches it (every job event, the gaze events, every tool result, the
// instructions, the opening line, the tool schema) may carry a fault's serial or
// fault description, or tell a faulty part from a sound one, except parts found
// or fixed; no event, look or job_status carries a part number.
// Checked in states with every mix of faults found by gaze, reported, fixed and open.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANDIDATES, CAR_PARTS, getPart, kindOf, type PartId } from "../shared/parts.ts";
import { SHELF_BOXES, SPARES, spareOf } from "../shared/spares.ts";
import { classic, CLASSIC_FAULTS, FAULTS, readyToFit } from "./classic.ts";
import { buildInstructions, openingLine, PART_IDS, RECOGNITION_CONTEXT, TOOLS } from "../server/agent.ts";
import { createJobStore, type JobEvent } from "../web/job-store.ts";
import { buildModel } from "../web/hud/logic.ts";
import type { Perception } from "../web/hud/perception.ts";
import { describeJobEvent, EventPolicy } from "../web/voice/events.ts";
import { buildLook, focusView } from "../web/voice/look.ts";
import { createToolHandlers, jobView } from "../web/voice/tools.ts";

/** Each fault and the sound part it must read like. */
const SIBLING: Record<string, PartId> = {
  wheel_rear_left: "wheel_rear_right",
  mirror_right: "mirror_left",
  headlamp_front_left: "headlamp_front_right",
  brake_disc_front_right: "brake_disc_front_left",
};

/** A fault named by its side and kind, as a sentence could ("the rear-left tyre", "right mirror"). */
const SIDE_WORDS: Record<string, RegExp> = {
  wheel_rear_left: /\b(rear[- ]left|left[- ]rear)\b[^.]{0,12}\b(wheel|tyre|tire)/i,
  mirror_right: /\bright\b[^.]{0,8}\bmirror/i,
  headlamp_front_left: /\b(front[- ])?left\b[^.]{0,8}\b(headlamp|headlight|lamp)/i,
  brake_disc_front_right: /\b(front[- ])?right\b[^.]{0,8}\b(brake|disc)/i,
};

const NUMBERS = SPARES.map((s) => s.partNumber);
const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

/** No candidate's serial or fault description. */
function assertNoFaultText(what: string, value: unknown) {
  const t = text(value);
  for (const f of CANDIDATES) for (const needle of [f.serial, f.fault]) assert.ok(!t.includes(needle), `${what} carries ${needle}: ${t}`);
}

/** No part number at all. */
function assertNoNumbers(what: string, value: unknown) {
  const t = text(value);
  for (const n of NUMBERS) assert.ok(!t.includes(n), `${what} carries ${n}: ${t}`);
}

/**
 * The car has one exhaust and one grille: their names are the words for their kind, which the guidance and
 * the complaints use whatever the job. That they read alike faulty or sound is checked under "Any job".
 */
const ONE_OF_A_KIND = new Set<PartId>(["exhaust", "grille", "wing_rear"]);

/** Names no part outside `allowed`, by name, id, or (for a fault) side and kind. */
function assertNamesOnly(what: string, value: unknown, allowed: readonly PartId[]) {
  const t = text(value);
  for (const p of CAR_PARTS) {
    if (allowed.includes(p.id) || ONE_OF_A_KIND.has(p.id)) continue;
    assert.ok(!t.includes(p.name) && !t.includes(p.id), `${what} names ${p.name}: ${t}`);
    if (SIDE_WORDS[p.id]) assert.doesNotMatch(t, SIDE_WORDS[p.id], `${what} names the ${p.name}`);
  }
}

/** The text with a part's name and id put as X: two parts' results compare equal when they read alike. */
const masked = (value: unknown, id: PartId) => text(value).replaceAll(getPart(id).name, "X").replaceAll(id, "X");

const rightBox = (id: PartId) => SHELF_BOXES.find((b) => b.partNumber === getPart(id).serial)!.id;
/** A spare that does not fit: one of the part's kind if there is one (the rear wing has no look-alike: any other). */
const wrongBox = (id: PartId) => (SHELF_BOXES.find((b) => b.partNumber !== getPart(id).serial && spareOf(b.partNumber)!.kind === kindOf(id)) ?? SHELF_BOXES.find((b) => b.partNumber !== getPart(id).serial))!.id;

type State = { name: string; gaze: PartId[]; reported: PartId[]; fixed: PartId[] };

/** Every mix: found by gaze, reported (faults and a sound part), fixed, open. */
const STATES: State[] = [
  { name: "fresh", gaze: [], reported: [], fixed: [] },
  { name: "found by gaze", gaze: ["headlamp_front_left", "brake_disc_front_right"], reported: [], fixed: [] },
  { name: "reported", gaze: [], reported: ["mirror_right", "door_left"], fixed: [] },
  { name: "fixed", gaze: [], reported: [], fixed: ["wheel_rear_left"] },
  { name: "mixed", gaze: ["mirror_right"], reported: ["headlamp_front_left", "bonnet"], fixed: ["wheel_rear_left"] },
  { name: "nearly done", gaze: ["brake_disc_front_right"], reported: ["wheel_front_right"], fixed: ["wheel_rear_left", "mirror_right", "headlamp_front_left"] },
];

/** A job in a given state, with the assistant's side: the tools, the job events told. */
function setUp(state: State) {
  const store = createJobStore(() => 1000, classic);
  const told: string[] = [];
  store.onEvent((e: JobEvent) => {
    const out = describeJobEvent(e);
    if (out) told.push(out.content);
  });
  let reported: PartId[] = [];
  const tools = createToolHandlers({
    job: () => store.snapshot(),
    report: (id) => {
      if (!reported.includes(id)) reported = [...reported, id];
      store.found(id, "voice");
    },
    reported: () => reported,
    now: () => 5000,
    look: () => ({}),
    point: () => ({ inView: true, direction: "ahead" }),
    clearPointers: () => 0,
  });
  for (const id of state.gaze) store.found(id);
  for (const id of state.reported) tools.report_fault({ partId: id });
  for (const id of state.fixed) {
    readyToFit(store, id, rightBox(id));
    store.install(id);
  }
  const knows = [...state.gaze, ...state.reported, ...state.fixed];
  return { store, told, tools, knows };
}

/** A perception with the focus on a part (or nothing), and every spare's tag in view. */
function perceive(focus: PartId | null): Perception {
  return {
    state: { focus: focus ? { partId: focus, name: getPart(focus).name } : null, focusStock: null, crouching: false, gazeActive: true, sparesInView: SHELF_BOXES.map((b) => b.id) },
  } as unknown as Perception;
}

const unfixedFaults = (state: State) => FAULTS.map((f) => f.id).filter((id) => !state.fixed.includes(id));
/** The faults the glasses have not marked: the guide must not tell them from their sound siblings. */
const unmarkedFaults = (state: State) => unfixedFaults(state).filter((id) => !state.gaze.includes(id) && !state.reported.includes(id));

for (const state of STATES) {
  test(`${state.name}: job events and job_status carry no fault text, no numbers, and name only marked, reported or fixed parts`, async () => {
    const { tools, told, knows } = setUp(state);
    for (const t of told) {
      assertNoFaultText("a job event", t);
      assertNoNumbers("a job event", t);
      assertNamesOnly("a job event", t, knows);
    }
    const status = await tools.job_status({});
    assertNoFaultText("job_status", status);
    assertNoNumbers("job_status", status);
    assertNamesOnly("job_status", status, knows);
  });

  test(`${state.name}: report_fault reads the same for every fault not marked and its sound sibling; the glasses then confirm only the fault`, async () => {
    for (const id of unmarkedFaults(state)) {
      const sound = SIBLING[id];
      const a = setUp(state);
      const b = setUp(state);
      const onFault = await a.tools.report_fault({ partId: id });
      const onSound = await b.tools.report_fault({ partId: sound });
      assert.equal(masked(onFault, id), masked(onSound, sound));
      assertNoFaultText("report_fault", onFault);
      assert.ok(a.store.snapshot().found.includes(id), "a real fault is found (the HUD counts it)");
      assert.deepEqual(b.store.snapshot(), setUp(state).store.snapshot(), "a sound part changes nothing in the job");
      assert.equal(b.told.length, setUp(state).told.length, "no event for a sound part");
      assert.equal(a.told.length, b.told.length + 1, "the glasses confirm the fault: one event");
      assertNamesOnly("the confirmation", a.told.at(-1), [...a.knows, id]);
      assertNoNumbers("the confirmation", a.told.at(-1));
      assert.match(JSON.stringify(jobView(a.store.snapshot(), [])), new RegExp(`marked faulty by the glasses: ${getPart(id).name}`), "the job state shows the fault marked");
      assertNoNumbers("the job state", jobView(a.store.snapshot(), []));
      const complaints = async (x: ReturnType<typeof setUp>) => ((await x.tools.job_status({})) as { complaints: unknown }).complaints;
      assert.deepEqual(await complaints(b), await complaints(setUp(state)), "the complaints unchanged for a sound part");
    }
  });

  test(`${state.name}: the gaze event, look and point_at read the same on a fault not fixed and on its sound sibling`, async () => {
    const { store, tools } = setUp(state);
    const model = buildModel(store.snapshot());
    for (const id of unfixedFaults(state)) {
      const sound = SIBLING[id];
      const gaze = (part: PartId) => new EventPolicy(0, 0).tick(0, focusView(perceive(part), model));
      assert.equal(gaze(id).length, 1);
      assert.equal(masked(gaze(id), id), masked(gaze(sound), sound));
      assertNoNumbers("a gaze event", gaze(id));
      const look = (part: PartId) => buildLook(perceive(part), model, { x: 3, z: -1 }, [part]);
      assert.equal(masked(look(id), id), masked(look(sound), sound));
      assertNoNumbers("look", look(id));
      assertNoFaultText("look", look(id));
      assert.equal(masked(await tools.point_at({ partId: id }), id), masked(await tools.point_at({ partId: sound }), sound));
    }
    // look with nothing in focus: the parts it is given, in that order, and the spares by look and place
    const look = buildLook(perceive(null), model, { x: 3, z: -1 }, ["bonnet", "door_left"]);
    assert.deepEqual(look.parts_in_view, ["Bonnet", "Left door"]);
    assert.ok(look.spares_in_view.length > 0);
    assertNoNumbers("look", look);
  });

  test(`${state.name}: a refused fit reads the same on a fault not marked and on its sound sibling while it is on the car; taken off, a fault is found; no numbers`, () => {
    for (const id of unmarkedFaults(state)) {
      const sound = SIBLING[id];
      const a = setUp(state);
      const b = setUp(state);
      // still on the car: refused alike
      for (const s of [a, b]) s.store.pick(wrongBox(id));
      a.store.install(id);
      b.store.install(sound);
      assert.equal(masked(a.told.at(-1), id), masked(b.told.at(-1), sound));
      assert.match(a.told.at(-1)!, /refused: the .* is still on the car/);
      // taken off: a faulty part is found then (told as the faulty one), a sound one is told as a good part
      for (const s of [a, b]) s.store.drop();
      a.store.pick(id);
      b.store.pick(sound);
      assert.match(a.told.at(-1)!, /\(the faulty one\)/, "taken off the car: found");
      assert.match(b.told.at(-1)!, /It is a good part, not broken/, "taken off the car: a good part");
      assertNoNumbers("taken off", a.told.at(-1));
      assertNoNumbers("taken off", b.told.at(-1));
      // a spare that fits neither (the wrong box of one may be the other's right one)
      const serials = [getPart(id).serial, getPart(sound).serial];
      const neither = (SHELF_BOXES.find((x) => !serials.includes(x.partNumber) && spareOf(x.partNumber)!.kind === kindOf(id)) ?? SHELF_BOXES.find((x) => !serials.includes(x.partNumber)))!.id;
      for (const s of [a, b]) {
        s.store.drop();
        s.store.pick(neither);
      }
      a.store.install(id);
      b.store.install(sound);
      assert.match(a.told.at(-1)!, /refused: the spare does not match the/);
      assertNoNumbers("a refused fit", a.told.at(-1));
    }
  });

  test(`${state.name}: the instructions and the opening line name only marked, reported or fixed parts`, () => {
    const progress = { faults: [...CLASSIC_FAULTS], found: state.gaze, reported: state.reported, fixed: state.fixed };
    for (const [what, value] of [["buildInstructions", buildInstructions(progress)], ["openingLine", openingLine(progress)]] as const) {
      assertNoFaultText(what, value);
      assertNoNumbers(what, value);
      assertNamesOnly(what, value, [...state.gaze, ...state.reported, ...state.fixed]);
    }
    assert.ok(FAULTS.every((f) => buildInstructions(progress).includes(f.complaint)), "the complaints are all there");
  });
}

test("a fault found by sight, or confirmed when reported, is told (only the marked part, with its spare's place, no number); a sound part reported is not; the job state shows it marked", () => {
  const { told, store } = setUp({ name: "", gaze: ["mirror_right", "headlamp_front_left"], reported: ["brake_disc_front_right", "bonnet"], fixed: [] });
  assert.equal(told.length, 3, "two by sight, one confirmed; the bonnet is no fault");
  for (const [t, id] of told.map((t, i) => [t, (["mirror_right", "headlamp_front_left", "brake_disc_front_right"] as PartId[])[i]] as const)) {
    assertNoNumbers("a found event", t);
    assertNoFaultText("a found event", t);
    assertNamesOnly("a found event", t, [id]);
  }
  const view = jobView(store.snapshot(), ["brake_disc_front_right", "bonnet"]);
  const marked = view.complaints.filter((c) => c.status.startsWith("marked")).map((c) => c.status);
  assert.deepEqual(marked.sort(), ["marked faulty by the glasses: Front-left headlamp", "marked faulty by the glasses: Front-right brake disc", "marked faulty by the glasses: Right wing mirror"]);
  assert.match(JSON.stringify(view), /"box_id":"box-05"/);
  assertNoNumbers("the job state", view);
  assertNoFaultText("the job state", view);
  assertNamesOnly("the job state", view, ["mirror_right", "headlamp_front_left", "brake_disc_front_right", "bonnet"]);
});

test("the tool schema and the recognition context say nothing of the faults", () => {
  const schema = TOOLS.map((t) => {
    const params = structuredClone(t.parameters) as { properties: Record<string, { enum?: unknown }> };
    for (const p of Object.values(params.properties)) delete p.enum;
    return { ...t, parameters: params };
  });
  assertNoFaultText("the tool schema", schema);
  assertNoNumbers("the tool schema", schema);
  assertNamesOnly("the tool schema", schema, []);
  assert.deepEqual(PART_IDS, [...PART_IDS].sort(), "the part ids alphabetical");
  for (const tool of TOOLS) {
    const enumOf = (tool.parameters as { properties: Record<string, { enum?: unknown }> }).properties.partId?.enum;
    if (enumOf) assert.deepEqual(enumOf, PART_IDS);
  }
  // Recognition context: every spare's number, sorted, so the serials are only among them; no fault text.
  for (const f of CANDIDATES) assert.ok(!text(RECOGNITION_CONTEXT).includes(f.fault), f.fault);
  assertNamesOnly("the recognition context", RECOGNITION_CONTEXT, []);
  const listed = /: ([A-Z]{2}-\d{4}(, [A-Z]{2}-\d{4})*)\./.exec(RECOGNITION_CONTEXT.text!)![1].split(", ");
  assert.deepEqual(listed, [...NUMBERS].sort(), "every part number, sorted: the right spares not first");
});

test("every fault's kind has all its siblings among the parts, so a complaint cannot narrow it to one", () => {
  const SIDES: Record<string, string[]> = {
    wheel: ["front_left", "front_right", "rear_left", "rear_right"],
    brake_disc: ["front_left", "front_right", "rear_left", "rear_right"],
    mirror: ["left", "right"],
    headlamp: ["front_left", "front_right"],
    taillight: ["left", "right"],
    fender_front: ["left", "right"],
    door_handle: ["front_left", "front_right", "rear_left", "rear_right"],
  };
  for (const f of CANDIDATES) {
    if (ONE_OF_A_KIND.has(f.id)) continue; // one of each: nothing to narrow
    const kind = Object.keys(SIDES).find((k) => f.id.startsWith(`${k}_`));
    assert.ok(kind, `${f.id}: a kind with known sides`);
    const siblings = PART_IDS.filter((id) => id.startsWith(`${kind}_`));
    assert.deepEqual(siblings, SIDES[kind!].map((side) => `${kind}_${side}`), `${kind}: every side in the schema`);
    // and the siblings read alike in the registry: the same location wording, side apart
    const words = new Set(siblings.map((id) => getPart(id).location.replace(/\b(left|right) (front|rear)\b|(front|rear)-?(left|right)|\b(left|right)\b/g, "SIDE")));
    assert.equal(words.size, 1, `${kind}: ${[...words].join(" | ")}`);
  }
});

// ── Any job ─────────────────────────────────────────────────────────────────
// The app draws its faults: every candidate is faulty in some jobs and sound in
// others. What the guide hears about a part must not change with that until
// the glasses mark it.

/** A valid job with `id` faulty, and one with it sound: the other faults the same where they can be. */
function twoJobs(id: PartId): [PartId[], PartId[]] {
  const others = CANDIDATES.map((c) => c.id).filter((c) => c !== id && kindOf(c) !== kindOf(id));
  const rest = [others[0], others[3], others[7]];
  return [[id, ...rest], [others[11], ...rest]];
}

function assistantOf(faults: PartId[]) {
  const store = createJobStore(() => 1000, () => faults);
  const told: string[] = [];
  store.onEvent((e: JobEvent) => {
    const out = describeJobEvent(e);
    if (out) told.push(out.content);
  });
  const tools = createToolHandlers({
    job: () => store.snapshot(),
    report: (pid) => store.found(pid, "voice"),
    reported: () => [],
    now: () => 5000,
    look: () => ({}),
    point: () => ({ inView: true, direction: "ahead" }),
    clearPointers: () => 0,
  });
  return { store, told, tools };
}

for (const candidate of CANDIDATES) {
  test(`${candidate.id}: faulty or sound, the assistant hears the same of it`, async () => {
    const id = candidate.id;
    const [withIt, without] = twoJobs(id);
    const a = assistantOf(withIt);
    const b = assistantOf(without);
    const gaze = (s: ReturnType<typeof assistantOf>) => new EventPolicy(0, 0).tick(0, focusView(perceive(id), buildModel(s.store.snapshot())));
    assert.equal(text(gaze(a)), text(gaze(b)), "the gaze event");
    const look = (s: ReturnType<typeof assistantOf>) => buildLook(perceive(id), buildModel(s.store.snapshot()), { x: 3, z: -1 }, [id]);
    assert.equal(text(look(a)), text(look(b)), "look");
    assert.equal(text(await a.tools.point_at({ partId: id })), text(await b.tools.point_at({ partId: id })), "point_at");
    for (const s of [a, b]) {
      s.store.pick(wrongBox(id));
      s.store.install(id);
    }
    assert.equal(a.told.at(-1), b.told.at(-1), "a refused fit, the part still on");
    // reported: the same note; only where it is a fault do the glasses confirm it
    for (const s of [a, b]) s.store.drop();
    const told = [a.told.length, b.told.length];
    assert.equal(text(await a.tools.report_fault({ partId: id })), text(await b.tools.report_fault({ partId: id })), "report_fault");
    assert.ok(a.store.snapshot().found.includes(id) && !b.store.snapshot().found.includes(id), "found only where it is a fault");
    assert.deepEqual([a.told.length - told[0], b.told.length - told[1]], [1, 0], "only the fault is confirmed, by an event");
    assert.match(a.told.at(-1)!, new RegExp(`^The glasses confirmed the ${getPart(id).name} \\(${id}\\) the technician named: it is faulty\\.`));
    assertNoNumbers("the confirmation", a.told.at(-1));
    // taken off the car, not marked: in hand the faulty one is found; the sound one is a good part
    const [c, d] = [assistantOf(withIt), assistantOf(without)];
    for (const s of [c, d]) s.store.pick(id);
    assert.ok(c.store.snapshot().found.includes(id) && !d.store.snapshot().found.includes(id));
    assert.match(c.told.at(-1)!, /\(the faulty one\)/);
    assert.match(d.told.at(-1)!, /It is a good part, not broken/);
    for (const t of [c.told.at(-1), d.told.at(-1)]) assertNoNumbers("taken off", t);
  });
}
