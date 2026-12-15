import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { QUOTE_TTL_MS, RING_TIMEOUT_MS } from "../fixtures/seed.ts";
import { addDays, flightById, flightsFor, MAX_FLIGHT_NUMBER, routeExists as routeExistsSync, routeTimesCount, seatPosition } from "../server/schedule.ts";
import { AirlineService, type BookingQuoteInput, DomainError } from "../server/service.ts";
import { AIRPORTS, latinScript, resolveAirport } from "../fixtures/airports.ts";
import { airlineInfo, TOPICS, type Topic } from "../server/policy.ts";
import { routeOf } from "../server/tools/kit.ts";
import { travelerErrors } from "../shared/traveler-rules.ts";

const BLANK = { firstName: "", lastName: "", gender: "", birthDate: "", nationality: "", docType: "", docNumber: "", docCountry: "", docExpiry: "", frequentFlyer: "" };

const START = Date.parse("2026-11-24T10:00:00Z");
const TODAY = "2026-11-24";

const BORN = { adult: "1990-04-02", child: "2018-05-06", infant: "2026-03-01" } as const;

/** Most tests are about flights and seats: travelers get plausible details unless a test gives its own. */
function withDetails(input: BookingQuoteInput): BookingQuoteInput {
  return {
    contact: { email: "nora@example.com", phone: "+44 20 7946 0000" },
    ...input,
    passengers: input.passengers.map((p) => ({
      gender: "female",
      birthDate: BORN[p.type ?? "adult"],
      nationality: "British",
      document: { type: "passport", number: "X1234567", country: "United Kingdom", expiry: "2035-01-01" },
      ...p,
    })),
  };
}

function setup(opts: { details?: boolean } = {}) {
  let now = START;
  const service = new AirlineService(new DatabaseSync(":memory:"), () => now);
  if (opts.details !== false) {
    const raw = service.quoteBooking.bind(service);
    service.quoteBooking = (sandbox, input) => raw(sandbox, withDetails(input));
  }

  return { service, advance: (ms: number) => (now += ms) };
}

const rejects = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: unknown) => e instanceof DomainError && e.code === code, `expected ${code}`);

const reed = [
  { firstName: "Nora", lastName: "Reed" },
  { firstName: "Eli", lastName: "Reed" },
];

test("the timetable is the same every time, 3 or 4 nonstop flights a day", () => {
  const a = flightsFor("LHR", "JFK", "2026-12-04");
  const b = flightsFor("LHR", "JFK", "2026-12-04");
  assert.deepEqual(a, b);
  assert.ok(a.length >= 3 && a.length <= 4);
  for (const f of a) {
    assert.equal(flightById(f.flightId)?.flightId, f.flightId);
    assert.ok(f.fares.business > f.fares.economy);
  }
  assert.equal(flightById("SX9999-2026-12-04"), null);
  assert.equal(flightById("nonsense"), null);
});

test("every hub pair has flights", () => {
  const codes = ["LHR", "CDG", "FRA", "AMS", "IST", "DXB", "JFK", "LAX", "SIN", "HND"] as const;
  for (const a of codes) {
    for (const b of codes) {
      if (a !== b) {
        const n = flightsFor(a, b, "2026-12-10").length;
        assert.ok(n >= 3 && n <= 4, `${a}-${b}: ${n}`);
      }
    }
  }
});

test("a sandbox starts with the five seeded bookings, found by code and last name", () => {
  const { service } = setup();
  const b = service.findBooking("v", "k7m 2qx", "reed");
  assert.equal(b.code, "K7M2QX");
  assert.equal(b.passengers.length, 2);
  assert.equal(b.segments.length, 2);
  assert.equal(b.status, "confirmed");
  assert.equal(b.segments[0].flight.date, addDays(TODAY, 3));
  assert.equal(service.findBooking("v", "P4T9LA", "Tanaka").segments[0].cabin, "business");
  assert.equal(service.findBooking("v", "H5C1ZU", "Okafor").status, "flown");
  rejects(() => service.findBooking("v", "K7M2QX", "Smith"), "booking_not_found");
  rejects(() => service.findBooking("v", "ZZZZZZ", "Reed"), "booking_not_found");
});

test("search validates the request", () => {
  const { service } = setup();
  rejects(() => service.search("v", { from: "LHR", to: "LHR", date: addDays(TODAY, 3), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "same_airport");
  rejects(() => service.search("v", { from: "LHR", to: "JFK", date: "2026-11-01", party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "date_in_past");
  rejects(() => service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 90), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "date_too_far");
  // Self-contained: the latest bookable date and when this one opens, without words like "tomorrow" to misread.
  try {
    service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 90), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" });
    assert.fail("searched too far ahead");
  } catch (e) {
    const m = (e as Error).message;
    assert.match(m, /latest date that can be booked now is \w+day, /);
    assert.match(m, /can be booked from \w+day, .*, 30 days from today\./);
    assert.ok(!/tomorrow|today is/i.test(m.replace("days from today", "")), m);
  }
  rejects(() => service.search("v", { from: "LHR", to: "JFK", date: "2026-02-30", party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "invalid_date");
  rejects(() => service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 3), party: { adults: 9, children: 0, infants: 0 }, cabin: "economy" }), "passengers");
  rejects(
    () => service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 5), returnDate: addDays(TODAY, 3), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }),
    "return_before_outbound",
  );
  const r = service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 3), returnDate: addDays(TODAY, 10), party: { adults: 2, children: 0, infants: 0 }, cabin: "economy" });
  assert.ok(r.outbound.length >= 3);
  assert.ok(r.return && r.return.length >= 3);
});

test("today's flights that leave within the hour aren't offered", () => {
  const { service } = setup();
  const r = service.search("v", { from: "LHR", to: "CDG", date: TODAY, party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" });
  for (const f of r.outbound) {
    assert.ok(Date.parse(f.departUtc) - START >= 3600_000);
  }
});

test("booking two seats together: quote, confirm, seats held, idempotent", () => {
  const { service } = setup();
  const r = service.search("v", { from: "CDG", to: "SIN", date: addDays(TODAY, 4), party: { adults: 2, children: 0, infants: 0 }, cabin: "economy" });
  const f = r.outbound[0];
  const q = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: reed });
  assert.equal(q.priceDiffCents, f.fares.economy * 2);
  assert.match(q.lines.join("\n"), /together/);
  const before = service.seatMap("v", f.flightId).taken.length;
  const done = service.confirm("v", q.quoteId);
  assert.match(done.booking.code, /^[A-Z2-9]{6}$/);
  assert.equal(done.booking.totalPaidCents, q.priceDiffCents);
  assert.equal(service.seatMap("v", f.flightId).taken.length, before + 2);
  // Confirming again (a double tap, or the assistant too) gives the same booking.
  assert.deepEqual(service.confirm("v", q.quoteId), done);
  assert.equal(service.state("v").bookedHere.length, 1);
  assert.equal(service.findBooking("v", done.booking.code, "REED").code, done.booking.code);
});

test("chosen seats are checked: taken, wrong cabin, wrong count, made up", () => {
  const { service } = setup();
  const f = flightsFor("FRA", "IST", addDays(TODAY, 6))[0];
  const map = service.seatMap("v", f.flightId);
  const taken = map.taken.find((s) => Number(s.replace(/\D/g, "")) >= 7)!;
  const base = { outboundFlightId: f.flightId, cabin: "economy" as const, passengers: reed };
  rejects(() => service.quoteBooking("v", { ...base, seats: { [f.flightId]: [taken, "30F"] } }), "seat_taken");
  rejects(() => service.quoteBooking("v", { ...base, seats: { [f.flightId]: ["1A", "1C"] } }), "wrong_cabin");
  rejects(() => service.quoteBooking("v", { ...base, seats: { [f.flightId]: ["30F"] } }), "seat_count");
  rejects(() => service.quoteBooking("v", { ...base, seats: { [f.flightId]: ["99Z", "30F"] } }), "no_such_seat");
});

test("a seat lost between quote and confirm is caught at commit", () => {
  const { service } = setup();
  const f = flightsFor("AMS", "DXB", addDays(TODAY, 8))[1];
  const q1 = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [reed[0]] });
  const seat = q1.preview!.passengers[0].seats[0]!;
  const q2 = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [reed[1]], seats: { [f.flightId]: [seat] } });
  service.confirm("v", q2.quoteId);
  rejects(() => service.confirm("v", q1.quoteId), "seat_taken");
});

test("names are letters only", () => {
  const { service } = setup();
  const f = flightsFor("LHR", "AMS", addDays(TODAY, 3))[0];
  for (const bad of ["", "R2D2", "Robert'); DROP TABLE", "x".repeat(60)]) {
    rejects(() => service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [{ firstName: bad, lastName: "Reed" }] }), "invalid_name");
  }
  assert.ok(service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [{ firstName: "José", lastName: "O'Neil-Brown" }] }));
});

test("names and countries are in Latin letters, as on a passport, whatever language the chat is in", () => {
  const { service } = setup();
  const f = flightsFor("LHR", "AMS", addDays(TODAY, 3))[0];
  assert.throws(
    () => service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [{ firstName: "Вячеслав", lastName: "Reed" }] }),
    (e: DomainError) => e.code === "invalid_name" && /Latin letters/.test(e.message),
  );
  assert.throws(() => service.findBooking("v", "K7M2QX", "Рид"), (e: DomainError) => e.code === "last_name_script");
  const ctx = { today: TODAY, first: addDays(TODAY, 3), last: addDays(TODAY, 3), international: true };
  const e = travelerErrors("Ana", { ...BLANK, type: "adult", firstName: "Анна", lastName: "Müller", nationality: "Россия", docCountry: "Germany" } as never, ctx as never);
  assert.match(e.firstName!, /Latin/);
  assert.equal(e.lastName, undefined);
  assert.match(e.nationality!, /English/);
  assert.equal(e.docCountry, undefined);
});

test("quotes expire", () => {
  const { service, advance } = setup();
  const q = service.quoteMeal("v", "K7M2QX", "P1", "vegetarian");
  advance(QUOTE_TTL_MS + 1000);
  rejects(() => service.confirm("v", q.quoteId), "quote_expired");
  rejects(() => service.confirm("v", "Q99999"), "no_quote");
});

test("bags: priced per extra bag per flight, limit 3, bought bags aren't refunded", () => {
  const { service } = setup();
  const q = service.quoteBags("v", "K7M2QX", "P2", 1);
  assert.equal(q.priceDiffCents, 4500 * 2); // two Economy flights
  service.confirm("v", q.quoteId);
  assert.equal(service.findBooking("v", "K7M2QX", "Reed").passengers[1].bags, 1);
  rejects(() => service.quoteBags("v", "D2V8RN", "P1", 4), "bag_limit");
  rejects(() => service.quoteBags("v", "K7M2QX", "P2", 1), "no_change");
  rejects(() => service.quoteBags("v", "B9F3WE", "P1", 0), "bags_non_refundable");
  // Business includes two bags.
  assert.equal(service.quoteBags("v", "P4T9LA", "P1", 3).priceDiffCents, 4500);
});

test("a quote is stale once the booking changed", () => {
  const { service } = setup();
  const meal = service.quoteMeal("v", "K7M2QX", "P1", "vegan");
  service.confirm("v", service.quoteBags("v", "K7M2QX", "P1", 2).quoteId);
  rejects(() => service.confirm("v", meal.quoteId), "stale_quote");
});

test("upgrade: Economy to Business, price difference, new seats; refused when already Business or flown", () => {
  const { service } = setup();
  const b = service.findBooking("v", "K7M2QX", "Reed");
  const s = b.segments[0];
  const q = service.quoteUpgrade("v", "K7M2QX", s.segmentId);
  assert.equal(q.priceDiffCents, (s.flight.fares.business - s.flight.fares.economy) * 2);
  service.confirm("v", q.quoteId);
  const after = service.findBooking("v", "K7M2QX", "Reed");
  assert.equal(after.segments[0].cabin, "business");
  assert.ok(Object.values(after.segments[0].seats).every((seat) => Number(seat.replace(/\D/g, "")) <= 6));
  assert.equal(after.totalPaidCents, b.totalPaidCents + q.priceDiffCents);
  rejects(() => service.quoteUpgrade("v", "K7M2QX", s.segmentId), "already_business");
  rejects(() => service.quoteUpgrade("v", "P4T9LA", "S1"), "already_business");
  rejects(() => service.quoteUpgrade("v", "H5C1ZU", "S1"), "already_flown");
  rejects(() => service.quoteMeal("v", "H5C1ZU", "P1", "vegan"), "already_flown");
});

test("disruption: the next flight is cancelled, the airline rings, then rebooking for free", () => {
  const { service, advance } = setup();
  const { booking, call } = service.disrupt("v");
  assert.equal(booking.status, "disrupted");
  assert.equal(booking.segments[0].status, "cancelled");
  assert.equal(booking.segments[1].status, "confirmed");
  assert.equal(call.status, "ringing");
  assert.equal(call.to, "Nora Reed");
  rejects(() => service.quoteUpgrade("v", "K7M2QX", "S1"), "segment_not_active");
  rejects(() => service.quoteRebooking("v", "K7M2QX", "S2", "x"), "not_disrupted");

  const answered = service.answerCall("v");
  assert.equal(answered.segment.segmentId, "S1");
  rejects(() => service.answerCall("v"), "no_call");

  const { options } = service.rebookingOptions("v", "K7M2QX", "S1");
  assert.ok(options.length >= 3);
  assert.ok(!options.some((o) => o.flightId === booking.segments[0].flight.flightId));
  rejects(() => service.quoteRebooking("v", "K7M2QX", "S1", booking.segments[0].flight.flightId), "not_an_option");
  const q = service.quoteRebooking("v", "K7M2QX", "S1", options[0].flightId);
  assert.equal(q.priceDiffCents, 0);
  const done = service.confirm("v", q.quoteId);
  const seg = (id: string) => done.booking.segments.find((x) => x.segmentId === id)!;
  assert.equal(done.booking.status, "confirmed");
  assert.equal(seg("S1").status, "replaced");
  assert.equal(seg("S1").replacedBy, "S3");
  assert.equal(seg("S3").flight.flightId, options[0].flightId);
  assert.equal(seg("S3").direction, "outbound");
  // Shown in order: the replaced flight, its replacement, then the return.
  assert.deepEqual(done.booking.segments.map((x) => x.segmentId), ["S1", "S3", "S2"]);
  // The return is untouched.
  assert.equal(seg("S2").flight.flightId, booking.segments[1].flight.flightId);
  assert.deepEqual(seg("S2").seats, booking.segments[1].seats);

  // The next disruption cancels the next flight; an unanswered call is missed.
  const second = service.disrupt("v");
  assert.equal(second.call.segmentId, "S3");
  advance(RING_TIMEOUT_MS + 1000);
  assert.equal(service.state("v").call?.status, "missed");
});

test("cancelled flights show as cancelled in search and can't be booked", () => {
  const { service } = setup();
  const { booking } = service.disrupt("v");
  const f = booking.segments[0].flight;
  const r = service.search("v", { from: f.from, to: f.to, date: f.date, party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" });
  assert.equal(r.outbound.find((x) => x.flightId === f.flightId)?.status, "cancelled");
  rejects(() => service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [reed[0]] }), "flight_cancelled");
});

test("sandboxes are separate, and reset restores the seed", () => {
  const { service } = setup();
  service.confirm("a", service.quoteMeal("a", "K7M2QX", "P1", "vegan").quoteId);
  service.disrupt("a");
  assert.equal(service.findBooking("b", "K7M2QX", "Reed").passengers[0].meal, "standard");
  assert.equal(service.findBooking("b", "K7M2QX", "Reed").status, "confirmed");
  service.reset("a");
  const a = service.findBooking("a", "K7M2QX", "Reed");
  assert.equal(a.passengers[0].meal, "standard");
  assert.equal(a.status, "confirmed");
  assert.equal(service.state("a").call, null);
});

test("only the interaction we issued becomes the one to resume", () => {
  const { service } = setup();
  service.issued("v", "int-1");
  assert.equal(service.connected("v", "someone-elses"), false);
  assert.equal(service.conversation("v").interactionId, null);
  assert.equal(service.connected("v", "int-1"), true);
  assert.equal(service.conversation("v").interactionId, "int-1");
  service.issued("v", "int-2");
  assert.equal(service.conversation("v").interactionId, "int-1");
  service.connected("v", "int-2");
  assert.deepEqual(service.state("v").conversation, { exists: true, sessions: 2 });
});

test("bookings are found the way people say them: no spelling needed", () => {
  const { service } = setup();
  for (const name of ["Reed", "reed", "Read", "Reid", "REED "]) {
    assert.equal(service.findBooking("v", "K7M2QX", name).code, "K7M2QX", name);
  }
  assert.equal(service.findBooking("v", "D2V8RN", "Hadad").code, "D2V8RN");
  assert.equal(service.findBooking("v", "P4T9LA", "Tanaca").code, "P4T9LA");
  // One character of the code misheard, with the name exactly right.
  assert.equal(service.findBooking("v", "K7N2QX", "Reed").code, "K7M2QX");
  // But not both wrong, and not a different person.
  rejects(() => service.findBooking("v", "K7N2QX", "Read"), "booking_not_found");
  rejects(() => service.findBooking("v", "K7M2QX", "Novak"), "booking_not_found");
  rejects(() => service.findBooking("v", "K7M2QX", "Smith"), "booking_not_found");
});

test("airports resolve from what people say, and only served ones", () => {
  assert.equal(resolveAirport("LHR"), "LHR");
  assert.equal(resolveAirport("london"), "LHR");
  assert.equal(resolveAirport("New York City"), "JFK");
  assert.equal(resolveAirport("Zürich"), "ZRH");
  assert.equal(resolveAirport("Kraków"), null);
  assert.equal(resolveAirport("London Gatwick"), null);
  assert.equal(resolveAirport("Yokohama"), null);
  assert.equal(resolveAirport("Berlin"), "BER");
  assert.equal(resolveAirport("São Paulo"), "GRU");
  assert.equal(resolveAirport("sao paulo"), "GRU");
});

test("a place named in another language is sent back to be named in English, never called unserved", () => {
  const err = (from: string, to: string) => {
    try {
      routeOf(from, to);
    } catch (e) {
      return e as DomainError;
    }
    assert.fail("no error");
  };
  assert.deepEqual(routeOf("DXB", "New York"), { from: "DXB", to: "JFK" });
  const ru = err("Дубай", "Нью-Йорк");
  assert.equal(ru.code, "not_english");
  assert.match(ru.message, /Дубай.*Нью-Йорк/);
  assert.doesNotMatch(ru.message, /doesn't fly/);
  assert.equal(err("ドバイ", "JFK").code, "not_english");
  // Latin letters may still be another language: the error says to retry in English before calling it unserved.
  const es = err("Nueva York", "LHR");
  assert.equal(es.code, "not_served");
  assert.match(es.message, /English name/);
  assert.equal(latinScript("Kraków"), true);
  assert.equal(latinScript("Дубай"), false);
  const info = airlineInfo("destinations", "Дубай") as { destinations?: unknown[]; note: string };
  assert.equal(info.destinations, undefined);
  assert.match(info.note, /English/);
  assert.doesNotMatch(info.note, /doesn't fly/);
});

test("airline_info answers every topic, and filters destinations", () => {
  for (const t of Object.keys(TOPICS) as Topic[]) {
    assert.ok(airlineInfo(t), t);
  }
  const all = airlineInfo("destinations") as { destinations: unknown[] };
  assert.equal(all.destinations.length, AIRPORTS.length);
  const de = airlineInfo("destinations", "germany") as { destinations: string[] };
  assert.deepEqual(de.destinations.map((d) => d.match(/\((\w{3})\)/)![1]).sort(), ["BER", "FRA", "HAM", "MUC"]);
  const lju = airlineInfo("destinations", "Ljubljana") as { nonstop_from_here?: string[] };
  assert.ok(lju.nonstop_from_here?.includes("London") && lju.nonstop_from_here.includes("Zagreb"));
  const none = airlineInfo("destinations", "Yokohama") as { destinations: unknown[]; note?: string };
  assert.equal(none.destinations.length, 0);
  assert.ok(none.note);
});

test("the disruption trigger never dead-ends", () => {
  const { service } = setup();
  const first = service.disrupt("v");
  assert.equal(first.booking.code, "K7M2QX");
  // Not rebooked yet: the airline calls again about the same flight, nothing more is cancelled.
  const again = service.disrupt("v");
  assert.equal(again.call.segmentId, first.call.segmentId);
  assert.equal(again.booking.segments.filter((s) => s.status === "cancelled").length, 1);
  assert.equal(service.state("v").call?.status, "ringing");
  // Every flight cancelled and nothing rebookable left on K7M2QX: it moves on to another booking.
  const { options } = service.rebookingOptions("v", "K7M2QX", first.call.segmentId);
  service.confirm("v", service.quoteRebooking("v", "K7M2QX", first.call.segmentId, options[0].flightId).quoteId);
  for (let i = 0; i < 12; i++) {
    const r = service.disrupt("v");
    const pending = r.booking.segments.find((s) => s.status === "cancelled")!;
    const opts = service.rebookingOptions("v", r.booking.code, pending.segmentId).options;
    if (opts.length) {
      service.confirm("v", service.quoteRebooking("v", r.booking.code, pending.segmentId, opts[0].flightId).quoteId);
    }
  }
  assert.ok(service.state("v").call);
});

test("children and infants: fares, seats, laps, kids' meals and the rules", () => {
  const { service } = setup();
  const f = flightsFor("LHR", "CDG", addDays(TODAY, 9))[1];
  const family = [
    { firstName: "Anna", lastName: "Berg", type: "adult" as const },
    { firstName: "Leo", lastName: "Berg", type: "infant" as const },
    { firstName: "Ola", lastName: "Berg", type: "child" as const },
  ];
  const q = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: family });
  // Adult fare, 75% for the child, a flat fee for the infant.
  assert.equal(q.priceDiffCents, f.fares.economy + Math.round((f.fares.economy * 0.75) / 100) * 100 + 5000);
  // Sorted adults, children, infants; only the seated get seats.
  assert.deepEqual(q.preview!.passengers.map((p) => p.type), ["adult", "child", "infant"]);
  assert.equal(q.preview!.passengers[2].seats[0], null);
  assert.ok(q.preview!.passengers[1].seats[0]);
  const b = service.confirm("v", q.quoteId).booking;
  assert.equal(Object.keys(b.segments[0].seats).length, 2);
  assert.equal(b.passengers.find((p) => p.type === "child")!.meal, "child");
  // Search counts seats for adults and children only.
  const r = service.search("v", { from: "LHR", to: "CDG", date: addDays(TODAY, 9), party: { adults: 2, children: 2, infants: 2 }, cabin: "economy" });
  assert.equal(r.passengers, 4);
  // The rules.
  const one = (type: "adult" | "child" | "infant") => ({ firstName: "Kim", lastName: "Berg", type });
  rejects(() => service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [one("child")] }), "unaccompanied_minor");
  rejects(() => service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [one("adult"), one("infant"), one("infant")] }), "infants");
  rejects(() => service.search("v", { from: "LHR", to: "CDG", date: addDays(TODAY, 9), party: { adults: 0, children: 2, infants: 0 }, cabin: "economy" }), "unaccompanied_minor");
  rejects(() => service.search("v", { from: "LHR", to: "CDG", date: addDays(TODAY, 9), party: { adults: 2, children: 3, infants: 0 }, cabin: "economy" }), "passengers");
});

test("seat positions come from the layout: window, middle, aisle", () => {
  // 787: A B C | D E F | G H K ; A321: A B C | D E F
  assert.equal(seatPosition("Boeing 787-9", "12A"), "window");
  assert.equal(seatPosition("Boeing 787-9", "12B"), "middle");
  assert.equal(seatPosition("Boeing 787-9", "12C"), "aisle");
  assert.equal(seatPosition("Boeing 787-9", "12D"), "aisle");
  assert.equal(seatPosition("Boeing 787-9", "12E"), "middle");
  assert.equal(seatPosition("Boeing 787-9", "12K"), "window");
  assert.equal(seatPosition("Airbus A321neo", "9C"), "aisle");
  assert.equal(seatPosition("Airbus A321neo", "9F"), "window");
  assert.equal(seatPosition("Airbus A321neo", "99Z"), null);
});

test("the assistant can't confirm a quote the moment it appears; a tap can", () => {
  const { service, advance } = setup();
  const f = flightsFor("LHR", "AMS", addDays(TODAY, 5))[0];
  const q = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [reed[0]] });
  rejects(() => service.confirm("v", q.quoteId, { minAgeMs: 6000 }), "review_not_presented");
  advance(7000);
  assert.ok(service.confirm("v", q.quoteId, { minAgeMs: 6000 }).booking.code);
  const q2 = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [reed[1]] });
  assert.ok(service.confirm("v", q2.quoteId).booking.code);
});

test("compare days: the party's cheapest fare per day, up to a week", () => {
  const { service } = setup();
  const r = service.compareDays("v", { from: "DXB", to: "SIN", startDate: addDays(TODAY, 1), endDate: addDays(TODAY, 7), party: { adults: 2, children: 0, infants: 0 }, cabin: "economy" });
  assert.equal(r.days.length, 7);
  for (const d of r.days) {
    const cheapest = Math.min(...flightsFor("DXB", "SIN", d.date).map((f) => f.fares.economy)) * 2;
    assert.equal(d.cheapestCents, cheapest, d.date);
  }
  rejects(() => service.compareDays("v", { from: "DXB", to: "SIN", startDate: addDays(TODAY, 1), endDate: addDays(TODAY, 10), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "range");
});

test("travelers need gender and date of birth that fit their type, and a contact", () => {
  const { service } = setup({ details: false });
  const f = flightsFor("LHR", "CDG", addDays(service.state("v").today, 7))[0];
  const base = { outboundFlightId: f.flightId, cabin: "economy" as const, contact: { email: "nora@example.com", phone: "+44 20 7946 0000" } };
  const nora = { firstName: "Nora", lastName: "Reed", gender: "female", birthDate: "1990-04-02", nationality: "British", document: { type: "passport", number: "X1234567", country: "United Kingdom", expiry: "2035-01-01" } };
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ firstName: "Nora", lastName: "Reed" }] }), "traveler_details");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, gender: "robot" }] }), "traveler_details");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, birthDate: "2099-01-01" }] }), "traveler_details");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, birthDate: "2020-01-01" }] }), "traveler_age");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [nora, { ...nora, firstName: "Lily", type: "child", birthDate: "2010-01-01" }] }), "traveler_age");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [nora, { ...nora, firstName: "Jun", type: "infant", birthDate: "2023-01-01" }] }), "traveler_age");
  rejects(() => service.quoteBooking("v", { ...base, contact: { email: "nora", phone: "+44 20 7946 0000" }, passengers: [nora] }), "contact");
  rejects(() => service.quoteBooking("v", { ...base, contact: { email: "nora@example.com", phone: "12" }, passengers: [nora] }), "contact");
  rejects(() => service.quoteBooking("v", { ...base, contact: null, passengers: [nora] }), "contact");
  assert.ok(service.quoteBooking("v", { ...base, passengers: [nora] }));
});

test("international trips need nationality and a complete document valid until the last flight; domestic ones don't", () => {
  const { service } = setup({ details: false });
  const today = service.state("v").today;
  const f = flightsFor("LHR", "CDG", addDays(today, 7))[0];
  const base = { outboundFlightId: f.flightId, cabin: "economy" as const, contact: { email: "nora@example.com", phone: "+442079460000" } };
  const nora = { firstName: "Nora", lastName: "Reed", gender: "female", birthDate: "1990-04-02", nationality: "British" };
  const doc = { type: "passport", number: "X1234567", country: "United Kingdom", expiry: addDays(today, 400) };
  rejects(() => service.quoteBooking("v", { ...base, passengers: [nora] }), "traveler_document");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, nationality: null, document: doc }] }), "traveler_document");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, document: { ...doc, number: "" } }] }), "traveler_document");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, document: { ...doc, expiry: addDays(today, 3) } }] }), "document_expires");
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ ...nora, document: { ...doc, type: "library card" } }] }), "traveler_document");
  const q = service.quoteBooking("v", { ...base, passengers: [{ ...nora, document: doc }] });
  const b = service.confirm("v", q.quoteId).booking;
  assert.equal(b.passengers[0].details?.document?.number, "X1234567");
  assert.equal(b.contact?.email, "nora@example.com");
  // New York to Los Angeles stays in one country: no document needed.
  const us = flightsFor("JFK", "LAX", addDays(today, 7))[0];
  assert.ok(service.quoteBooking("v", { ...base, outboundFlightId: us.flightId, passengers: [{ firstName: "Nora", lastName: "Reed", gender: "female", birthDate: "1990-04-02" }] }));
});

test("traveler dates are checked as soon as they're given", async () => {
  const { dateProblems } = await import("../shared/traveler-dates.ts");
  const trip = { today: "2026-11-24", first: "2026-12-03", last: "2026-12-10" };
  const fields = (x: { field: string }[]) => x.map((p) => p.field);
  assert.deepEqual(fields(dateProblems("Milan", { type: "adult", birthDate: "1990-04-02", docExpiry: "1995-12-31" }, trip)), ["docExpiry"]);
  assert.deepEqual(fields(dateProblems("Milan", { type: "adult", birthDate: "1990-04-02", docExpiry: "2026-12-05" }, trip)), ["docExpiry"]);
  assert.deepEqual(fields(dateProblems("Milan", { type: "adult", birthDate: "2030-01-01", docExpiry: "" }, trip)), ["birthDate"]);
  assert.deepEqual(fields(dateProblems("Lily", { type: "adult", birthDate: "2019-06-10", docExpiry: "" }, trip)), ["birthDate"]);
  assert.deepEqual(fields(dateProblems("Jun", { type: "infant", birthDate: "2024-12-01", docExpiry: "" }, trip)), ["birthDate"]);
  assert.deepEqual(dateProblems("Milan", { type: "adult", birthDate: "1990-04-02", docExpiry: "2031-03-15" }, trip), []);
});

test("120-odd airports: hubs fly everywhere in range, others only to neighbours; hub flight numbers stay put", async () => {
  const { routeExists, nonstopFrom, flightById } = await import("../server/schedule.ts");
  assert.ok(AIRPORTS.length >= 120);
  assert.ok(routeExists("LJU", "LHR")); // spoke to hub
  assert.ok(routeExists("LJU", "ZAG")); // neighbours
  assert.ok(routeExists("SFO", "BOS")); // domestic, coast to coast
  assert.ok(!routeExists("LJU", "SYD")); // two spokes, far apart
  assert.ok(!routeExists("SYD", "LHR")); // beyond any nonstop's range
  assert.ok(nonstopFrom("SYD").includes("SIN"));
  // Every airport is reachable from somewhere, and every route's flights resolve by id.
  for (const a of AIRPORTS) {
    assert.ok(nonstopFrom(a.code).length > 0, a.code);
  }
  assert.equal(flightsFor("LHR", "CDG", "2026-12-03")[0].number, "SX100");
  const f = flightsFor("LJU", "LHR", "2026-12-03")[0];
  assert.match(f.number, /^SX\d{3,4}$/);
  assert.equal(flightById(f.flightId)?.from, "LJU");
  // Real flight numbers have at most 4 digits.
  assert.ok(MAX_FLIGHT_NUMBER <= 9999, `SX${MAX_FLIGHT_NUMBER}`);
  assert.equal(flightsFor("LJU", "SYD", "2026-12-03").length, 0);
});

test("every route has a timetable (no route hangs or comes back empty)", () => {
  for (const a of AIRPORTS) {
    for (const b of AIRPORTS) {
      if (a.code !== b.code && routeExistsSync(a.code, b.code)) {
        assert.ok(routeTimesCount(a.code, b.code) > 0, `${a.code}-${b.code}`);
      }
    }
  }
});

test("at least 20 major US airports", () => {
  assert.ok(AIRPORTS.filter((a) => a.country === "United States").length >= 20);
});

test("extras at booking: bags beyond the allowance per flight, meals, insurance per traveler", () => {
  const { service } = setup();
  const today = service.state("v").today;
  const out = flightsFor("LHR", "CDG", addDays(today, 7))[0];
  const back = flightsFor("CDG", "LHR", addDays(today, 10))[2];
  const base = { outboundFlightId: out.flightId, returnFlightId: back.flightId, cabin: "economy" as const };
  const plain = service.quoteBooking("v", { ...base, passengers: [{ firstName: "Nora", lastName: "Reed" }] });
  const q = service.quoteBooking("v", { ...base, insurance: true, passengers: [{ firstName: "Nora", lastName: "Reed", bags: 2, meal: "vegetarian" }] });
  assert.equal(q.priceDiffCents - plain.priceDiffCents, 2 * 2 * 4500 + 3900);
  assert.ok(q.lines.some((l) => /vegetarian meal/.test(l)));
  const b = service.confirm("v", q.quoteId).booking;
  assert.equal(b.passengers[0].bags, 2);
  assert.equal(b.passengers[0].meal, "vegetarian");
  assert.equal(b.insured, true);
  rejects(() => service.quoteBooking("v", { ...base, passengers: [{ firstName: "Nora", lastName: "Reed", bags: 9 }] }), "bag_limit");
});

test("connections: no nonstop means trips via a hub, booked as one trip with a segment per flight", () => {
  const { service } = setup();
  const today = service.state("v").today;
  const date = addDays(today, 8);
  const r = service.search("v", { from: "LJU", to: "SYD", date, party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" });
  assert.ok(r.outbound.length > 0);
  const c = r.outbound[0];
  assert.ok(c.legs && c.legs.length >= 2 && c.layovers!.every((l) => l.minutes >= 75));
  assert.equal(c.from, "LJU");
  assert.equal(c.to, "SYD");
  const q = service.quoteBooking("v", { outboundFlightId: c.flightId, cabin: "economy", passengers: [{ firstName: "Nora", lastName: "Reed" }] });
  assert.equal(q.preview!.flights.length, c.legs!.length);
  assert.ok(q.lines.some((l) => /connection in/.test(l)));
  const b = service.confirm("v", q.quoteId).booking;
  assert.equal(b.segments.length, c.legs!.length);
  assert.ok(b.segments.every((s) => s.direction === "outbound"));
  // A nonstop route still offers only nonstops.
  const ns = service.search("v", { from: "LHR", to: "CDG", date, party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" });
  assert.ok(ns.outbound.every((f) => !f.legs));
});

test("shared form rules: per-field errors, phone formats by country", async () => {
  const { travelerErrors, contactErrors, phoneCountryOf, formatNational } = await import("../shared/traveler-rules.ts");
  const ctx = { today: "2026-11-25", first: "2026-12-04", last: "2026-12-11", international: true };
  const blank = { type: "adult" as const, firstName: "", lastName: "", gender: "", birthDate: "", nationality: "", docType: "", docNumber: "", docCountry: "", docExpiry: "", frequentFlyer: "" };
  assert.deepEqual(Object.keys(travelerErrors("Ann", blank, ctx)).sort(), ["birthDate", "docCountry", "docExpiry", "docNumber", "docType", "firstName", "gender", "lastName", "nationality"]);
  assert.deepEqual(Object.keys(travelerErrors("Ann", blank, { ...ctx, international: false })).sort(), ["birthDate", "firstName", "gender", "lastName"]);
  const ok = { ...blank, firstName: "Ann", lastName: "Lee", gender: "female", birthDate: "1990-01-01", nationality: "British", docType: "passport", docNumber: "X1234567", docCountry: "United Kingdom", docExpiry: "2030-01-01" };
  assert.deepEqual(travelerErrors("Ann", ok, ctx), {});
  assert.match(travelerErrors("Ann", { ...ok, docExpiry: "2026-12-05" }, ctx).docExpiry!, /before the trip ends/);
  assert.match(travelerErrors("Ann", { ...ok, firstName: "R2D2" }, ctx).firstName!, /Letters/);
  assert.equal(phoneCountryOf("+44 20 7946 0000")?.iso, "GB");
  assert.equal(phoneCountryOf("+386 41 123 456")?.iso, "SI");
  assert.deepEqual(contactErrors({ email: "ann@example.com", phone: "+44 20 7946 0000" }), {});
  assert.match(contactErrors({ email: "ann@example.com", phone: "+44 20 79" }).phone!, /10 digits/);
  assert.match(contactErrors({ email: "ann@", phone: "" }).email!, /email/);
  assert.equal(formatNational("2079460000", [4, 6]), "2079 460000");
});

test("today follows the clock and the traveler's time zone, never the day the sandbox was made", () => {
  const { service, advance } = setup();
  assert.equal(service.state("v").today, TODAY);
  advance(8 * 86_400_000);
  assert.equal(service.state("v").today, addDays(TODAY, 8));
  // 10:00 UTC is already midnight of the next day in Kiritimati (UTC+14), midnight of the same day in Honolulu (UTC-10).
  service.setTimezone("v", "Pacific/Kiritimati");
  assert.equal(service.state("v").today, addDays(TODAY, 9));
  service.setTimezone("v", "Pacific/Honolulu");
  assert.equal(service.state("v").today, addDays(TODAY, 8));
});

test("the sample bookings move with the calendar; the traveler's own bookings stay", () => {
  const { service, advance } = setup();
  const seeded = service.findBooking("v", "K7M2QX", "Reed").segments[0].flight.date;
  const f = flightsFor("LHR", "CDG", addDays(TODAY, 2))[0];
  const q = service.quoteBooking("v", { outboundFlightId: f.flightId, cabin: "economy", passengers: [{ firstName: "Nora", lastName: "Quinn" }] });
  const own = service.confirm("v", q.quoteId).booking.code;
  advance(7 * 86_400_000);
  assert.equal(service.findBooking("v", "K7M2QX", "Reed").segments[0].flight.date, addDays(seeded, 7));
  assert.equal(service.findBooking("v", own, "Quinn").status, "flown");
  rejects(() => service.search("v", { from: "LHR", to: "JFK", date: addDays(TODAY, 3), party: { adults: 1, children: 0, infants: 0 }, cabin: "economy" }), "date_in_past");
});
