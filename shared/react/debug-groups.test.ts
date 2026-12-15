import assert from "node:assert/strict";
import { test } from "node:test";
import type { ConversationLogEntry } from "@soniox/client";
import { groupRows } from "./debug-groups.ts";

const log = [
  { type: "tool_start", call_id: "a", name: "add_item" },
  { type: "agent_output_start", output_index: 0 },
  { type: "user_hearing" },
  { type: "tool_result", call_id: "a" },
  { type: "agent_output_end", output_index: 0 },
  { type: "agent_output_start", output_index: 1 },
].map((message, i) => ({ seq: i + 1, at: i, dir: "in", connection: 1, message }) as unknown as ConversationLogEntry);

test("groups get a rail from their first message to their last, beside those that overlap", () => {
  const { rows, columns } = groupRows(log, new Set());
  assert.equal(columns, 2);
  assert.deepEqual(
    rows.map((r) => r.rails.map((l) => `${l.column}${l.up ? "↑" : ""}${l.dot ? "•" : ""}${l.down ? "↓" : ""}`).join(" ")),
    // The last message is alone in its group: no rail.
    ["0•↓", "0↑↓ 1•↓", "0↑↓ 1↑↓", "0↑• 1↑↓", "1↑•", ""],
  );
  assert.deepEqual(rows.flatMap((r) => r.head ?? []).map((h) => [h.label, h.others]), [["add_item", 1], ["output 0", 1]]);
});

test("a folded group keeps its first message, and the one that is asked for", () => {
  assert.deepEqual(groupRows(log, new Set(["output 1/0"])).rows.map((r) => r.entry.seq), [1, 2, 3, 4, 6]);
  assert.deepEqual(groupRows(log, new Set(["output 1/0"]), 5).rows.map((r) => r.entry.seq), [1, 2, 3, 4, 5, 6]);
});
