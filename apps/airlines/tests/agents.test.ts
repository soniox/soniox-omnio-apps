// The two agents (server/agents/) and their tools (server/tools/, one file each):
// separate instructions and tool sets, instructions without data, short tool
// descriptions.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { AIRPORTS } from "../fixtures/airports.ts";
import { INSTRUCTIONS_AND_TOOLS_LIMIT, toolDefinitionChars } from "../../../shared/server/index.ts";
import { AGENTS } from "../server/agents/index.ts";
import { ACTIONS, SCREEN_TOOLS } from "../server/tools/index.ts";

const { assistant, "support-agent": support } = AGENTS;

test("the support agent is its own agent: own persona and instructions, no booking tools", () => {
  assert.notEqual(support.instructions, assistant.instructions);
  assert.notEqual(support.persona, assistant.persona);
  const names = support.tools.map((t) => t.name);
  for (const booking of ["search_flights", "compare_days", "seat_map", "choose_seats", "quote_booking", "select_flights", "enter_travelers", "set_extras", "show_booking_step", "edit_traveler_field", "show_tab"]) {
    assert.ok(!names.includes(booking), `support has ${booking}`);
  }
  for (const needed of ["airline_info", "find_booking", "rebooking_options", "quote_rebooking", "confirm", "end_call"]) {
    assert.ok(names.includes(needed), `support lacks ${needed}`);
  }
});

test("one tool per file in server/tools/, named after the tool", () => {
  const files = readdirSync(new URL("../server/tools/", import.meta.url))
    .filter((f) => f.endsWith(".ts") && f !== "index.ts" && f !== "kit.ts")
    .map((f) => f.slice(0, -3))
    .sort();
  assert.deepEqual(files, [...Object.keys(ACTIONS), ...Object.keys(SCREEN_TOOLS)].sort());
});

for (const agent of Object.values(AGENTS)) {
  test(`${agent.id}: instructions under the limit, and behaviour, not data`, () => {
    const text = agent.instructions;
    assert.ok(text.length < 11_000, `${text.length} characters`);
    for (const a of AIRPORTS) {
      assert.ok(!new RegExp(`\\b${a.code}\\b`).test(text), `mentions ${a.code}`);
    }
    assert.ok(!/\$\d/.test(text), "mentions a price");
    assert.ok(!/\d+ ?(%|kg|days|minutes)/.test(text), "mentions a number rule");
    assert.ok(text.includes(agent.persona), "names its persona");
    assert.ok(agent.tools.length <= 64, "Omnio takes at most 64 tools");
    const total = text.length + toolDefinitionChars(agent.tools);
    assert.ok(total <= INSTRUCTIONS_AND_TOOLS_LIMIT, `instructions and tools: ${total} characters`);
  });

  test(`${agent.id}: every tool description is short (Omnio's limit is 1024 characters; ours, 900)`, () => {
    for (const t of agent.tools) {
      assert.ok(t.description.length <= 900, `${t.name}: ${t.description.length}`);
    }
  });
}
