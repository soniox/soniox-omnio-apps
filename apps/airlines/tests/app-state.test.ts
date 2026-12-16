// What the agents see of the page (web/app-state.ts): every content fits Omnio's
// limit (4,000 bytes) and the names fit its cap (32 per interaction), on the
// biggest screens the app can show; the support agent sees no Book names.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { BrowserConversation } from "@soniox/client";
import { AIRPORTS } from "../fixtures/airports.ts";
import { sessionInput, sessionStart } from "../server/session.ts";
import { AirlineService } from "../server/service.ts";
import { addDays } from "../server/schedule.ts";
import { appState, loadingState } from "../web/app-state.ts";
import { applyAction, BLANK_TRAVELER, EMPTY, followAsked, type Screen } from "../web/screen.ts";

const START = Date.parse("2026-11-24T10:00:00Z");
const TODAY = "2026-11-24";
const service = new AirlineService(new DatabaseSync(":memory:"), () => START);
const bytes = (c: unknown) => (c == null ? 0 : new TextEncoder().encode(typeof c === "string" ? c : JSON.stringify(c)).length);

/** A round trip for 4 adults and 4 infants, flights picked, every traveler half filled with long values. */
function bigScreen(from: string, to: string): Screen | null {
  let r;
  try {
    r = service.search("v1", { from, to, date: addDays(TODAY, 7), returnDate: addDays(TODAY, 14), party: { adults: 4, children: 0, infants: 4 }, cabin: "economy" } as never);
  } catch {
    return null;
  }
  const s = applyAction({ ...EMPTY, today: TODAY }, "search_flights", r as never);
  const long = "Featherstonehaugh-Montgomery";

  return {
    ...s,
    bookView: "trip",
    selection: { outbound: r.outbound[0]?.flightId ?? null, return: r.return?.[0]?.flightId ?? null },
    names: s.names.map((n, i) => ({ ...n, ...BLANK_TRAVELER, firstName: i % 2 ? "" : long, lastName: long, nationality: i % 3 ? "" : "United Kingdom" })),
    extrasShown: true,
    seats: Object.fromEntries((r.outbound[0] ? [r.outbound[0].flightId] : []).map((id) => [id, ["11A", "11B", "11C", "11D"]])),
  };
}

test("every name fits in 4,000 bytes, on the biggest screens of routes to and from three hubs", () => {
  let checked = 0;
  const hubs = AIRPORTS.filter((a) => ["LHR", "JFK", "SIN"].includes(a.code));
  const routes = hubs.flatMap((h) => AIRPORTS.flatMap((x) => [[h, x], [x, h]]));
  for (const [a, b] of routes) {
    {
      if (a.code === b.code) {
        continue;
      }
      const s = bigScreen(a.code, b.code);
      if (!s) {
        continue;
      }
      checked++;
      for (const channel of ["assistant", "support"] as const) {
        for (const [name, content] of Object.entries(appState(s, channel))) {
          assert.ok(bytes(content) <= 4000, `${a.code}-${b.code} ${channel} ${name}: ${bytes(content)} bytes`);
        }
      }
    }
  }
  assert.ok(checked > 20, `only ${checked} routes searched`);
});

test("Omnio generates the opening with the current SDK screen, including cleared names on resume", (t) => {
  const conversation = new BrowserConversation({ get_grant: () => { throw new Error("Unexpected connection"); } });
  t.after(() => conversation.dispose());
  const start = (s: Screen, resume: boolean) => {
    for (const [name, value] of Object.entries(appState(s, "assistant"))) conversation.appState.set(name, value);
    const input = sessionInput.parse({ kind: "assistant", initial_state: conversation.appState.toInitialState({ resume: true }) });
    const config = sessionStart(service, "v1", input)(resume);
    assert.deepEqual(config.opening, { mode: "agent" });
    return config.initial_state;
  };
  const first = start(bigScreen("LHR", "JFK")!, false);
  assert.match(String(first.screen), /travelers form/);
  assert.match(String(first.selected_flights), /London to New York/);
  assert.equal(first.quote, undefined);
  assert.equal(JSON.parse(first.session).conversation, "new");
  const resumed = start({ ...EMPTY, tab: "manage" }, true);
  assert.match(String(resumed.screen), /Manage/);
  assert.equal(resumed.selected_flights, null);
  assert.equal(resumed.traveler_1, null);
  assert.equal(JSON.parse(resumed.session).conversation, "resumed");
});

test("support receives verified booking and cancellation facts, never scripted speech", () => {
  const id = "support-openings";
  const code = "K7M2QX";
  const chat = sessionStart(service, id, { kind: "support_chat", booking: code })(false);
  assert.deepEqual(chat.opening, { mode: "agent" });
  assert.equal(JSON.parse(chat.initial_state.session).open_booking.booking_code, code);
  const { call } = service.disrupt(id, code);
  const answer = sessionStart(service, id, { kind: "support_answer" });
  for (const config of [answer(true), answer(false)]) {
    assert.deepEqual(config.opening, { mode: "agent" });
    const context = JSON.parse(config.initial_state.session).cancelled_flight_call;
    assert.equal(context.contact, "airline_call");
    assert.equal(context.cancelled_flight.segment_id, call.segmentId);
  }
  const reconnect = sessionStart(service, id, { kind: "support_call", dropped: true })(true);
  assert.equal(JSON.parse(reconnect.initial_state.session).conversation, "reconnected");
  assert.equal(JSON.parse(reconnect.initial_state.session).cancelled_flight_call.contact, "after_answered_call");
  service.disrupt(id, code);
  service.declineCall(id);
  const callback = sessionStart(service, id, { kind: "support_call" })(false);
  assert.equal(JSON.parse(callback.initial_state.session).cancelled_flight_call.contact, "after_missed_call");
});

test("a booking open on Manage fits, and carries the ids the change tools take", () => {
  const b = service.findBooking("v1", "B9F3WE", "Novak");
  const s = applyAction({ ...EMPTY, today: TODAY }, "find_booking", b as never);
  const st = appState(s, "support");
  assert.ok(bytes(st.booking) <= 4000);
  assert.match(JSON.stringify(st.booking), /passenger_id/);
  assert.match(JSON.stringify(st.booking), /segment_id/);
  assert.match(String(st.screen), /B9F3WE/);
});

test("the names fit Omnio's cap of 32 (with loading and the server's session)", () => {
  const names = new Set([...Object.keys(appState(EMPTY, "assistant")), ...Object.keys(appState(EMPTY, "support")), "loading", "session"]);
  assert.ok(names.size <= 32, `${names.size} names`);
});

test("the support agent sees only the Support screen", () => {
  const s = bigScreen("LHR", "JFK")!;
  const st = appState(s, "support");
  for (const name of ["search", "selected_flights", "traveler_form", "traveler_1", "extras", "just_booked"]) {
    assert.equal(st[name], null, name);
  }
  assert.notEqual(appState(s, "assistant").search, null);
});

test("an empty page shows nothing but the screen", () => {
  const st = appState({ ...EMPTY, today: TODAY }, "assistant");
  assert.match(String(st.screen), /search form/);
  for (const [name, content] of Object.entries(st)) {
    if (name !== "screen") {
      assert.equal(content, null, name);
    }
  }
  assert.equal(loadingState(null, START), null);
  assert.match(String(loadingState({ label: "Searching flights", start: START, ms: 4000 }, START + 1000)), /Searching flights: 25% done, about 3 s left/);
});

test("pointing_at: what the mouse is on, for \"this one\"; the support agent hears only of replacement flights", () => {
  const s = bigScreen("LHR", "JFK")!;
  assert.equal(appState(s, "assistant").pointing_at, null);
  assert.match(String(appState(s, "assistant", "option 2: SX104, departs 11:25").pointing_at), /mouse is on option 2: SX104/);
  assert.equal(appState(s, "support", "option 2: SX104, departs 11:25").pointing_at, null);
  assert.match(String(appState(s, "support", "replacement option 1: SX990, departs 14:05 on 2026-12-09").pointing_at), /replacement option 1/);
});

test("the search bar the traveler set is read until it's searched", () => {
  const form = { from: "DXB", to: "JFK", roundTrip: false, date: addDays(TODAY, 7), returnDate: "", party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" } as const;
  const set = { ...EMPTY, today: TODAY, searchForm: form };
  assert.match(String(appState(set, "assistant").search_form), /Dubai \(DXB\) to New York \(JFK\).*not searched yet/);
  assert.equal(appState(set, "support").search_form, null);
  const r = service.search("v1", { from: "DXB", to: "JFK", date: form.date, party: form.party, cabin: "economy" } as never);
  assert.equal(appState(applyAction(set, "search_flights", r as never), "assistant").search_form, null);
});


test("the search bar follows each lookup of the assistant as it comes, not only the search with a date", () => {
  const form = { from: "LHR", to: "JFK", roundTrip: false, date: addDays(TODAY, 7), returnDate: "", party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" } as const;
  const party = { adults: 2, children: 0, infants: 0 };
  // The route checked without a date: the route, the travelers and the cabin; the date stays.
  const checked = applyAction({ ...EMPTY, today: TODAY }, "search_flights", { from: "BUD", to: "ORD", party, cabin: "business", routeOnly: true } as never);
  assert.equal(checked.search, null);
  assert.deepEqual(followAsked(form, checked.asked!), { ...form, from: "BUD", to: "ORD", party, cabin: "business" });
  // The days compared: the same.
  const days = service.compareDays("v1", { from: "BUD", to: "ORD", startDate: addDays(TODAY, 38), endDate: addDays(TODAY, 44), party, cabin: "economy" } as never);
  const compared = applyAction({ ...EMPTY, today: TODAY }, "compare_days", days as never);
  assert.deepEqual(followAsked(form, compared.asked!), { ...form, from: "BUD", to: "ORD", party });
  // A search with dates: the dates too.
  const r = service.search("v1", { from: "BUD", to: "ORD", date: addDays(TODAY, 42), returnDate: addDays(TODAY, 49), party, cabin: "economy" } as never);
  const searched = applyAction(compared, "search_flights", r as never);
  assert.deepEqual(followAsked(form, searched.asked!), { from: "BUD", to: "ORD", roundTrip: true, date: addDays(TODAY, 42), returnDate: addDays(TODAY, 49), party, cabin: "economy" });
});
