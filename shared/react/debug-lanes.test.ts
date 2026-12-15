import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConversationLogEntry } from "@soniox/client";
import type { ConnectionPhase, FeedItem } from "./debug-feed.ts";
import { heardOf, lanesOf, notesOf, placeBars, placeMarks, placeNotes } from "./debug-lanes.ts";

let seq = 0;
const entry = (at: number, dir: "in" | "out", message: object) => ({ seq: ++seq, at, dir, connection: 1, message }) as unknown as ConversationLogEntry;

test("an output lasts until it has played, and the user's speech until it becomes input", () => {
  const { bars, marks, ticks } = lanesOf([
    entry(0, "in", { type: "interaction_ready" }),
    entry(1000, "in", { type: "agent_output_start", output_index: 0 }),
    entry(1100, "in", { type: "agent_output_text", output_index: 0, text: "Hello" }),
    entry(3000, "out", { type: "position", output_index: 0, played_s: 2, done: true }),
    entry(4000, "in", { type: "user_hearing", final: "", nonfinal: "my in" }),
    entry(5000, "in", { type: "user_input", text: "My internet", typed: false }),
  ]);
  assert.deepEqual(
    bars.map(({ lane, from, to, text }) => ({ lane, from, to, text })),
    [
      { lane: "omnio", from: 1000, to: 3000, text: "Hello" },
      { lane: "user", from: 4000, to: 5000, text: "My internet" },
    ],
  );
  assert.deepEqual(marks.map((m) => m.type), ["interaction_ready"]);
  assert.deepEqual(ticks.map((t) => t.type), ["agent_output_start", "agent_output_text", "position", "user_hearing"]);
});

test("the output's audio is neither a mark nor a tick, and leaves its bar as it was", () => {
  const { bars, marks, ticks } = lanesOf([
    entry(1000, "in", { type: "agent_output_start", output_index: 0 }),
    entry(1100, "in", { type: "agent_output_audio", output_index: 0, audio: "" }),
    entry(1200, "in", { type: "agent_output_text", output_index: 0, text: "Hi." }),
    entry(1300, "in", { type: "agent_output_audio", output_index: 0, audio: "" }),
  ]);
  assert.deepEqual(
    bars.map(({ from, to, text }) => ({ from, to, text })),
    [{ from: 1000, to: 1200, text: "Hi." }],
  );
  assert.deepEqual(marks, []);
  assert.deepEqual(ticks.map((t) => t.type), ["agent_output_start", "agent_output_text"]);
});

test("a cancelled output ends where it was cancelled, and input ends the user's speech", () => {
  const { bars } = lanesOf([
    entry(0, "in", { type: "agent_output_start", output_index: 0 }),
    entry(500, "in", { type: "user_hearing", final: "", nonfinal: "wait" }),
    entry(1000, "in", { type: "agent_output_cancel", output_index: 0, cause: "user" }),
    entry(1500, "out", { type: "position", output_index: 0, played_s: 1, done: true }),
    entry(2000, "in", { type: "user_input", text: "Wait.", typed: false }),
  ]);
  assert.equal(bars[0]!.to, 1000);
  assert.deepEqual(bars.slice(1).map((b) => [b.from, b.to, b.text]), [[500, 2000, "Wait."]]);
});

test("an output that waits for the one before it starts where it starts to play", () => {
  const { bars } = lanesOf([
    entry(0, "in", { type: "agent_output_start", output_index: 0 }),
    entry(500, "in", { type: "agent_output_start", output_index: 1 }),
    entry(2000, "out", { type: "position", output_index: 0, played_s: 2, done: true }),
    entry(2300, "out", { type: "position", output_index: 1, played_s: 0.3, done: false }),
  ]);
  assert.deepEqual(bars.map((b) => [b.from, b.to]), [[0, 2000], [2000, 2300]]);
});

test("a tool's result is a mark once: the app's own, or the server's for a tool run elsewhere", () => {
  const { marks, ticks } = lanesOf([
    entry(0, "in", { type: "tool_start", call_id: "a", name: "add_item" }),
    entry(10, "out", { type: "tool_result", call_id: "a", error: "No such list" }),
    entry(20, "in", { type: "tool_result", call_id: "a", status: "error", output: "No such list" }),
    entry(30, "in", { type: "tool_start", call_id: "b", name: "find" }),
    entry(40, "in", { type: "tool_result", call_id: "b", status: "ok", output: "{}" }),
  ]);
  assert.deepEqual(
    marks.filter((m) => m.type === "tool_result").map((m) => [m.lane, m.text, m.bad, m.detail]),
    [["user", "add_item", true, "No such list"], ["omnio", "find", false, "{}"]],
  );
  assert.deepEqual(ticks.map((t) => t.seq), [marks[1]!.seq + 1]);
});

test("a cancelled output tells what the user heard of it", () => {
  const { bars, marks } = lanesOf([
    entry(0, "in", { type: "agent_output_start", output_index: 0 }),
    entry(10, "in", { type: "agent_output_text", output_index: 0, text: "Thursday at ten would work." }),
    entry(900, "in", { type: "agent_output_cancel", output_index: 0, cause: "user" }),
    entry(950, "in", { type: "agent_output_heard", output_index: 0, text: "Thursday at ten" }),
  ]);
  assert.deepEqual([bars[0]!.heard!.text, bars[0]!.heard!.rest], ["Thursday at ten", "would work."]);
  assert.equal(bars[0]!.to, 900);
  assert.equal(marks[0]!.output, bars[0]);
  assert.deepEqual(heardOf(1, "One  two three", "One two"), { seq: 1, text: "One  two", rest: "three", percent: 57 });
  assert.deepEqual(heardOf(1, "One two", ""), { seq: 1, text: "", rest: "One two", percent: 0 });
});

test("bars that overlap share the lane, and marks don't cover each other", () => {
  const bar = (from: number, to: number) => ({ seq: 1, lane: "omnio" as const, from, to, text: "" });
  const placed = placeBars([bar(0, 2000), bar(1000, 3000), bar(5000, 6000)], 0, 40);
  assert.deepEqual(placed.map((b) => [b.column, b.columns]), [[0, 2], [1, 2], [0, 1]]);
  const mark = (at: number) => ({ seq: 1, lane: "user" as const, type: "state", at, text: "" });
  assert.deepEqual(placeMarks([mark(0), mark(10), mark(5000)], 0, 40).map((m) => m.top), [0, 18, 200]);
});

test("errors and reconnects are noted, and the time without a connection is a gap until it is back", () => {
  const status = (at: number, phase: ConnectionPhase) => ({ kind: "status", key: `${at}`, at, text: phase, phase }) as FeedItem;
  const error = (at: number, text: string, extra: object = {}) => ({ kind: "error", key: `${at}`, at, text, ...extra }) as FeedItem;
  const dropped = [status(0, "connecting"), status(1000, "connected"), error(2000, "connection lost", { phase: "ended" }), status(2001, "reconnecting")];
  const { notes, gaps } = notesOf([
    ...dropped,
    error(9000, "NetworkError"),
    status(9000, "ended"),
    status(9001, "reconnecting"),
    status(20501, "connected"),
    error(21000, "user_text_rejected: too_long", { message: "user_text_rejected" }),
    status(30000, "ended"),
  ]);
  assert.deepEqual(notes.map((n) => [n.type, n.text]), [
    ["error", "connection lost"],
    ["lost", "Reconnecting"],
    ["error", "NetworkError"],
    ["lost", "Reconnecting again"],
    ["back", "Reconnected after 18.5 s"],
  ]);
  assert.deepEqual(gaps, [{ from: 2001, to: 20501, back: true }]);
  assert.deepEqual(placeNotes(notes, 0, 1).map((n) => n.top), [2, 20, 38, 56, 74]);
  assert.deepEqual(notesOf(dropped).gaps, [{ from: 2001, back: false }]);
  assert.deepEqual(notesOf([...dropped, status(9000, "ended")]).gaps, [{ from: 2001, to: 9000, back: false }]);
  assert.deepEqual(notesOf([status(0, "connecting"), error(500, "microphone blocked"), status(500, "ended")]), {
    notes: [{ key: "500", at: 500, type: "error", text: "microphone blocked" }],
    gaps: [],
  });
});

test("an interruption is a gap until the connection is restored, or a new one is ready", () => {
  const status = (at: number, phase: ConnectionPhase) => ({ kind: "status", key: `${at}`, at, text: phase, phase }) as FeedItem;
  const begin = [status(0, "connecting"), status(1000, "connected"), status(2000, "interrupted")];
  const restored = notesOf([...begin, status(5200, "restored")]);
  assert.deepEqual(restored.notes.map((n) => [n.type, n.text]), [["lost", "Connection interrupted"], ["back", "Restored after 3.2 s"]]);
  assert.deepEqual(restored.gaps, [{ from: 2000, to: 5200, back: true }]);
  const lost = { kind: "error", key: "e", at: 5000, text: "connection lost", phase: "ended" } as FeedItem;
  const resumed = notesOf([...begin, lost, status(5001, "reconnecting"), status(9000, "connected")]);
  assert.deepEqual(resumed.notes.map((n) => n.text), ["Connection interrupted", "connection lost", "Reconnecting", "Reconnected after 7.0 s"]);
  assert.deepEqual(resumed.gaps, [{ from: 2000, to: 9000, back: true }]);
  // Ended without a reconnect.
  assert.deepEqual(notesOf([...begin, lost]).gaps, [{ from: 2000, to: 5000, back: false }]);
});
