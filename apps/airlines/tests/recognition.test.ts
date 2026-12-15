// The recognition context (server/recognition.ts): the domain's words,
// never data (airports, booking codes, names), which a real airline couldn't list.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AIRPORTS } from "../fixtures/airports.ts";
import { SEED_BOOKINGS } from "../fixtures/seed.ts";
import { RECOGNITION_LIMIT, recognitionContext } from "../server/recognition.ts";

for (const agent of ["assistant", "support-agent"] as const) {
  test(`${agent}: the recognition context has the airline's vocabulary, no data`, () => {
    const ctx = recognitionContext(agent);
    const { terms = [] } = ctx;
    for (const t of ["Soniox Air", "Skye", "Alex", "Business", "halal", "checked bag"]) {
      assert.ok(terms.includes(t), t);
    }
    assert.equal(new Set(terms).size, terms.length, "no duplicates");
    const all = JSON.stringify(ctx);
    for (const a of AIRPORTS) assert.ok(!new RegExp(`\\b(${a.code}|${a.city})\\b`).test(all), `mentions ${a.city}`);
    for (const b of SEED_BOOKINGS) {
      assert.ok(!all.includes(b.code), `mentions ${b.code}`);
      for (const p of b.passengers) assert.ok(!all.includes(p.last), `mentions ${p.last}`);
    }
    assert.ok(all.length < RECOGNITION_LIMIT);
  });
}
