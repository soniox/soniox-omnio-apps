import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { AirlineService } from "../server/service.ts";
import { ACTIONS } from "../server/tools/index.ts";
import type { AirportCode } from "../shared/types.ts";
import { appState } from "../web/app-state.ts";
import { searchFeedback, selectFlights } from "../web/flight-tools.ts";
import { applyAction, bookingArgs, EMPTY, type Screen } from "../web/screen.ts";
import { editTravelerField, enterTravelers } from "../web/traveler-tools.ts";

const service = new AirlineService(new DatabaseSync(":memory:"), () => Date.parse("2026-11-24T10:00:00Z"));
const initial = { ...EMPTY, today: "2026-11-24" };
function search(adults = 1, children = 0, to: AirportCode = "SFO") {
  return service.search("demo", {
    from: "JFK", to, date: "2026-12-04", returnDate: "2026-12-11",
    party: { adults, children, infants: 0 }, cabin: "economy",
  });
}
function draft(adults = 1, children = 0, to: AirportCode = "SFO") {
  const r = search(adults, children, to);
  const results = applyAction(initial, "search_flights", r);
  return selectFlights(results, { outbound_flight_id: r.outbound[0].flightId, return_flight_id: r.return![0].flightId }).next;
}

test("the chosen return can follow the outbound immediately; changing one leg leaves the other alone", () => {
  const r = search();
  const results = applyAction(initial, "search_flights", r);
  const back = r.return![0].flightId;
  assert.throws(() => selectFlights(results, { return_flight_id: back }), /outbound/);
  const out = selectFlights(results, { outbound_flight_id: r.outbound[0].flightId }).next;
  assert.equal(out.leg, "return");
  assert.equal(bookingArgs(out), null);
  const both = selectFlights(out, { return_flight_id: back }).next;
  assert.equal(both.bookView, "trip");
  const changed = selectFlights(both, { outbound_flight_id: r.outbound[2].flightId }).next;
  assert.deepEqual(changed.selection, { outbound: r.outbound[2].flightId, return: back });
  assert.match(JSON.stringify(appState(changed, "assistant").search), /"options_visible":false/);
  assert.throws(() => selectFlights(changed, { return_flight_id: "unknown" }), /available/);
});

test("a Russian name gets a checkable Latin draft; a supplied spelling wins without replacing the traveler", () => {
  const { next, say } = enterTravelers(draft(), {
    travelers: [{ traveler: 1, first_name: "Наталья", last_name: "Жукова", gender: "female", date_of_birth: "1990-04-09" }],
  });
  assert.equal(next.names[0].firstName, "Natalia");
  assert.equal(next.names[0].lastName, "Zhukova");
  assert.ok(say.check_spelling);
  const corrected = enterTravelers(next, { travelers: [{ traveler: 1, first_name: "Natalya" }] }).next;
  assert.deepEqual(corrected.names[0], { ...next.names[0], firstName: "Natalya" });
  assert.throws(() => enterTravelers(corrected, { travelers: [{ traveler: 1, first_name: "Elena" }] }), /Nothing was written/);
  const replaced = enterTravelers(corrected, { travelers: [{ traveler: 1, replace_person: true, first_name: "Елена" }] }).next;
  assert.equal(replaced.names[0].firstName, "Elena");
  for (const key of ["gender", "lastName", "birthDate"] as const) assert.equal(replaced.names[0][key], "");
});

test("letter edits never jump to a surname or another person, even if the wrong letter occurs there", () => {
  const { next } = enterTravelers(draft(2), { travelers: [
    { traveler: 1, first_name: "Vyvian", last_name: "Petrov" },
    { traveler: 2, first_name: "Yana", last_name: "Volkova" },
  ] });
  const edit = { traveler: 1, field: "first_name", find: "Y", replace_with: "I" } as const;
  assert.throws(() => editTravelerField(next, { ...edit, find: "V" }), /Multiple matches/);
  assert.throws(() => editTravelerField(next, { ...edit, find: "V", position: 2 }), /Nothing was changed/);
  assert.throws(() => editTravelerField(next, { ...edit, field: "last_name" }), /Nothing was changed/);
  assert.throws(() => editTravelerField(next, { ...edit, traveler: 2, field: "last_name", find: "V" }), /Multiple matches/);
  const fixed = editTravelerField(next, edit);
  assert.equal(fixed.say.position, 2);
  assert.equal(fixed.say.now, "Vivian");
  assert.equal(fixed.next.names[0].lastName, "Petrov");
  assert.deepEqual(fixed.next.names[1], next.names[1]);
  assert.throws(() => editTravelerField(fixed.next, edit), /Nothing was changed/);
  const positioned = editTravelerField(next, { ...edit, traveler: 2, field: "last_name", find: "V", position: 6 });
  assert.equal(positioned.say.now, "Volkoia");
});

test("adding an adult retains the draft, opens the missing person and prices the actual extras", () => {
  const contact = { email: "vypetrov@example.com", phone: "+12025550123" };
  const { next, say } = enterTravelers(draft(), {
    travelers: [{ traveler: 1, first_name: "Vita", last_name: "Petrov", gender: "female", date_of_birth: "1991-03-20", nationality: "Russia" }],
    contact,
  });
  assert.deepEqual(say.contact, contact);
  const before: Screen = {
    ...next, bookView: "extras", extrasShown: true, seats: { [next.selection.outbound!]: ["14A"] },
    extras: { insurance: true, meals: ["vegan"], bags: [2] },
  };
  const r = search(2);
  const after = applyAction(before, "search_flights", r);
  assert.deepEqual(after.selection, before.selection);
  assert.deepEqual(after.seats, {});
  assert.deepEqual(after.names[0], before.names[0]);
  assert.deepEqual(after.contact, before.contact);
  assert.deepEqual(after.extras, { insurance: true, meals: ["vegan", "standard"], bags: [2, 0] });
  assert.equal(after.bookView, "trip");
  assert.equal(after.formTab, 1);
  const feedback = searchFeedback(before, after, {});
  assert.ok("open_section" in feedback);
  assert.equal(feedback.open_section, "Traveler 2");
  const complete = enterTravelers(after, { travelers: [{ traveler: 2, first_name: "Нина", last_name: "Петрова", gender: "female", date_of_birth: "1994-06-24" }] });
  assert.deepEqual(complete.say.still_needed, []);
  assert.match(complete.say.nationality!, /Optional/);
  assert.match(complete.say.next, /Wait/);
  assert.equal(complete.next.bookView, "trip");
  const quote = ACTIONS.quote_booking;
  const input = quote.input.parse(bookingArgs(complete.next));
  assert.equal(input.outbound_flight_id, before.selection.outbound);
  assert.equal(input.return_flight_id, before.selection.return);
  const review = quote.run(service, "demo", input, { tap: false });
  assert.match(JSON.stringify(review.say), /Travel insurance for all 2 travelers/);
  assert.match(JSON.stringify(review.say), /Nina Petrova/);
});

test("an inserted adult does not inherit a child's details; a sold-out leg is not retained", () => {
  const s = draft(1, 1);
  s.names[1].firstName = "Leo";
  s.extras.bags[1] = 1;
  const r = search(2, 1);
  r.return![0].seatsLeft.economy = 2;
  const after = applyAction(s, "search_flights", r);
  assert.deepEqual(after.names.map((n) => n.firstName), ["", "", "Leo"]);
  assert.deepEqual(after.extras.bags, [0, 0, 1]);
  assert.deepEqual(after.extras.meals, ["standard", "standard", "child"]);
  assert.equal(after.selection.outbound, s.selection.outbound);
  assert.equal(after.selection.return, null);
  assert.equal(after.leg, "return");
  assert.equal(after.bookView, "results");
  assert.throws(() => selectFlights(after, { return_flight_id: s.selection.return! }), /available/);
});

test("international forms still require nationality and document; invalid date corrections are not written", () => {
  const { next, say } = enterTravelers(draft(1, 0, "LHR"), {
    travelers: [{ traveler: 1, first_name: "Elena", last_name: "Zhukova", gender: "female", date_of_birth: "1991-10-20" }],
  });
  assert.match(say.still_needed[0], /nationality, document type/);
  const rejected = enterTravelers(next, { travelers: [{ traveler: 1, date_of_birth: "1991-15-31" }] });
  assert.ok(rejected.say.not_written?.length);
  assert.equal(rejected.next.names[0].birthDate, "1991-10-20");
});
