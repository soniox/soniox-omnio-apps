// The assistant's instructions, tools and recognition context (server/agent.ts),
// and where the technician stands (web/voice/look.ts), and pointer geometry.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildInstructions, openingLine, PART_IDS, RECOGNITION_CONTEXT, TOOLS } from "../server/agent.ts";
import { CANDIDATES } from "../shared/parts.ts";
import { CLASSIC_FAULTS, FAULTS } from "./classic.ts";
import { bearingOf, bearingText, edgePoint } from "../web/hud/guide.ts";
import { standingAt } from "../web/voice/look.ts";
import { CAR_DIMS } from "../web/world/layout.ts";
import { createToolHandlers } from "../web/voice/tools.ts";

const faults = [...CLASSIC_FAULTS];
const empty = { faults, reported: [], fixed: [] };

test("instructions are short and carry the complaints and the job as it stands", () => {
  const text = buildInstructions({ faults, found: ["mirror_right", "headlamp_front_left"], reported: ["brake_disc_front_right", "headlamp_front_left", "bonnet"], fixed: ["headlamp_front_left"] });
  assert.ok(text.length < 5000, String(text.length));
  for (const f of FAULTS) assert.ok(text.includes(f.complaint), f.complaint);
  assert.match(text, /Fixed: Front-left headlamp\. Marked faulty by the glasses, not fixed: Right wing mirror\. Reported by the technician, not fixed: Front-right brake disc, Bonnet\./);
  assert.match(buildInstructions(empty), /Fixed: none\. Marked faulty by the glasses, not fixed: none\. Reported by the technician, not fixed: none\./);
  assert.match(text, /Tell, never ask\. Never ask the technician a question/);
  assert.match(text, /heavy mechanics' jargon/);
  assert.match(text, /In every language: speak the language the technician speaks, with that language's own workshop slang/);
  assert.match(text, /Your mood is the state "annoyance"/);
  assert.match(text, /They ignore or refuse what you said: call raise_annoyance\./);
  assert.match(text, /asks you anything: be openly annoyed.*then answer once in plain, simple words/);
  assert.match(text, /"It grinds when I brake\." \(look: crouch at each front wheel/);
  assert.doesNotMatch(text, /\bpit\b|under the car|axle stand|electric/i, "no pit, no stands, a petrol car");
  const total = text.length + JSON.stringify(TOOLS).length;
  assert.ok(total < 32_000, String(total));
});

test("opening line: a start, or back mid-job", () => {
  assert.match(openingLine(empty), /Four complaints on the card\. First up: "It pulls to one side and thumps\." So walk round the car and look at each tyre/);
  assert.doesNotMatch(openingLine(empty), /\?/, "the guide tells, never asks");
  assert.match(openingLine({ ...empty, faults: faults.slice(0, 3) }), /Three complaints/);
  assert.match(openingLine({ faults, reported: ["brake_disc_front_right"], fixed: ["brake_disc_front_right"] }), /1 of 4 sorted/);
  assert.match(openingLine({ faults, reported: ["bonnet"], fixed: [] }), /0 of 4 sorted/);
});

test("tools are valid function tools with strict schemas, and each has a handler", () => {
  const names = TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual([...names].sort(), ["check_part_number", "clear_pointers", "job_status", "look", "point_at", "raise_annoyance", "report_fault"]);
  const handlers = createToolHandlers({} as never);
  assert.deepEqual([...names].sort(), Object.keys(handlers).sort());
  for (const tool of TOOLS) {
    assert.equal(tool.type, "function");
    assert.ok(tool.description.length <= 1024, tool.name);
    const params = tool.parameters as { type: string; additionalProperties: boolean; properties: Record<string, any>; required: string[] };
    assert.equal(params.type, "object");
    assert.equal(params.additionalProperties, false);
    for (const r of params.required) assert.ok(params.properties[r], `${tool.name}.${r}`);
    if (params.properties.partId) assert.deepEqual(params.properties.partId.enum, PART_IDS);
  }
});

test("recognition context is small and names the part numbers", () => {
  const c = RECOGNITION_CONTEXT;
  const size = (c.general ?? []).reduce((n, g) => n + g.key.length + g.value.length + 1, 0) + (c.text ?? "").length + (c.terms ?? []).reduce((n, t) => n + t.length + 1, 0);
  assert.ok(size < 10_000, String(size));
  for (const f of CANDIDATES) assert.ok(c.text!.includes(f.serial), f.serial);
});

test("where the technician stands", () => {
  assert.equal(standingAt(-2.4, -3.5), "at the parts shelf, in front of the middle rack");
  assert.equal(standingAt(0.3, -3.5), "at the wheel stand, right of the parts shelf");
  assert.equal(standingAt(2.4, 0), "at the front of the car");
  assert.equal(standingAt(CAR_DIMS.tailX - 0.6, 0.2), "behind the car");
  assert.equal(standingAt(CAR_DIMS.frontAxleX, -CAR_DIMS.width / 2 - 0.6), "by the car's front-left");
  assert.equal(standingAt(CAR_DIMS.frontAxleX, CAR_DIMS.width / 2 + 0.6), "by the car's front-right");
  assert.equal(standingAt(0, CAR_DIMS.width / 2 + 0.8), "beside the car, passenger's (right) side");
  assert.equal(standingAt(-6.6, 0.3), "outside, in front of the garage door");
});

test("pointer geometry: edge arrows and bearings", () => {
  const right = edgePoint(1, 0, 1000, 600, 40);
  assert.deepEqual({ x: right.x, y: right.y, angle: right.angle }, { x: 960, y: 300, angle: 0 });
  assert.equal(bearingOf({ x: -0.5, y: -1.2, z: 2 }).turn, "behind");
  assert.equal(bearingOf({ x: 0.2, y: 0, z: -3 }).turn, "ahead");
  assert.equal(bearingText({ turn: "right", level: "down" }), "to your right, low down");
  assert.equal(bearingText({ turn: "ahead", level: "level" }), "ahead");
  assert.equal(bearingText(bearingOf({ x: 0.3, y: 2, z: -4 })), "ahead, high up");
  assert.ok(!/\d|metre| m\b/.test(bearingText(bearingOf({ x: 4, y: -1, z: -1 }))), "no distance in a bearing");
});
