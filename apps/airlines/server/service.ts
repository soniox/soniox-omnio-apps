// Soniox Air's systems for one visitor at a time (a sandbox): search, seats,
// bookings, the three changes (bags, upgrade, meal), disruptions, rebooking,
// the outbound call and the conversation to resume. Every rule lives here; the
// routes, the assistant's tools and the tests all go through this class.
//
// Every write is two steps: a quote (what changes, what it costs), then
// confirm(quoteId). Confirm re-checks everything against the current state,
// refuses a quote that is stale or expired, and returns the same result if it
// is confirmed twice. Time is injectable so tests can move the clock.
import { randomInt } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { AIRPORT } from "../fixtures/airports.ts";
import { latinScript } from "../shared/traveler-rules.ts";
import {
  BAG_PRICE_CENTS,
  DISRUPTION_REASON,
  DISRUPTION_TARGET,
  FREE_BAGS,
  INSURANCE_CENTS,
  MAX_BOOKINGS,
  MIN_LEAD_MS,
  QUOTE_TTL_MS,
  RING_TIMEOUT_MS,
  SEED_BOOKINGS,
} from "../fixtures/seed.ts";
import { cabinLabel, city, duration, flightLine, longDate, MEAL_LABEL, money, shortDate } from "../shared/format.ts";
import { CHILD_FARE_SHARE, fareFor, INFANT_FEE_CENTS, type Party, partyFare, partyLabel, seatedCount } from "../shared/fares.ts";
import {
  type AirportCode,
  BOOKING_WINDOW_DAYS,
  type Booking,
  type Cabin,
  type Contact,
  type Flight,
  type IncomingCall,
  MAX_BAGS,
  MAX_PASSENGERS,
  type Meal,
  MEALS,
  type Passenger,
  type PaxType,
  type Quote,
  type QuoteKind,
  type SeatMap,
  type Segment,
  type SegmentStatus,
  type Snapshot,
  type TravelerDetails,
} from "../shared/types.ts";
import { checkContact, checkTraveler, type TravelerInput } from "./traveler.ts";
import {
  addDays,
  allSeats,
  baseTaken,
  cabinOfSeat,
  daysBetween,
  localDate,
  connectionsFor,
  flightById,
  flightsFor,
  itineraryById,
  isDate,
  pickSeats,
  routeExists,
  seatCabins,
  seatsTogether,
  seatWithPosition,
} from "./schedule.ts";

/** An expected failure. The message is written to be read out to the traveler. */
export class DomainError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
    readonly retryable = false,
  ) {
    super(message);
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  -- The day the sample bookings are dated from (not "today": that comes from the clock).
  today TEXT NOT NULL,
  next_quote INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  sandbox_id TEXT NOT NULL,
  code TEXT NOT NULL,
  last_name TEXT NOT NULL,
  source TEXT NOT NULL,
  total_paid INTEGER NOT NULL,
  version INTEGER NOT NULL,
  next_segment INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (sandbox_id, code)
);
CREATE TABLE IF NOT EXISTS passengers (
  sandbox_id TEXT NOT NULL,
  code TEXT NOT NULL,
  pax_id TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  meal TEXT NOT NULL,
  bags INTEGER NOT NULL,
  PRIMARY KEY (sandbox_id, code, pax_id)
);
CREATE TABLE IF NOT EXISTS segments (
  sandbox_id TEXT NOT NULL,
  code TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  flight_id TEXT NOT NULL,
  cabin TEXT NOT NULL,
  status TEXT NOT NULL,
  replaced_by TEXT,
  PRIMARY KEY (sandbox_id, code, segment_id)
);
CREATE TABLE IF NOT EXISTS seat_assignments (
  sandbox_id TEXT NOT NULL,
  flight_id TEXT NOT NULL,
  seat TEXT NOT NULL,
  code TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  pax_id TEXT NOT NULL,
  PRIMARY KEY (sandbox_id, flight_id, seat)
);
CREATE TABLE IF NOT EXISTS quotes (
  sandbox_id TEXT NOT NULL,
  quote_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  code TEXT,
  payload TEXT NOT NULL,
  view TEXT NOT NULL,
  booking_version INTEGER,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  result TEXT,
  PRIMARY KEY (sandbox_id, quote_id)
);
CREATE TABLE IF NOT EXISTS disruptions (
  sandbox_id TEXT NOT NULL,
  flight_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  PRIMARY KEY (sandbox_id, flight_id)
);
CREATE TABLE IF NOT EXISTS calls (
  sandbox_id TEXT NOT NULL,
  call_id TEXT NOT NULL,
  code TEXT NOT NULL,
  segment_id TEXT NOT NULL,
  to_name TEXT NOT NULL,
  status TEXT NOT NULL,
  rang_at INTEGER NOT NULL,
  PRIMARY KEY (sandbox_id, call_id)
);
CREATE TABLE IF NOT EXISTS conversations (
  sandbox_id TEXT PRIMARY KEY,
  interaction_id TEXT,
  pending_id TEXT,
  sessions INTEGER NOT NULL
);
`;

const TABLES = ["bookings", "passengers", "segments", "seat_assignments", "quotes", "disruptions", "calls", "conversations"];

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Lowercase, no accents, letters only: for comparing names. */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");

/** Levenshtein distance, for names and codes heard slightly wrong. */
export function editDistance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }

  return d[b.length];
}

/** A rough sound key (first letter, then consonant groups): Reed = Read = Reid, Haddad = Hadad. */
export function sounds(name: string): string {
  const groups: Record<string, string> = { b: "1", f: "1", p: "1", v: "1", c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2", d: "3", t: "3", l: "4", m: "5", n: "5", r: "6" };
  let key = name.charAt(0);
  let last = groups[name.charAt(0)] ?? "";
  for (const ch of name.slice(1)) {
    const g = groups[ch] ?? "";
    if (g && g !== last) {
      key += g;
    }
    if (!"hw".includes(ch)) {
      last = g;
    }
  }

  return (key + "000").slice(0, 4);
}

/** "k7m-2qx" → "K7M2QX" */
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

const NAME = /^[\p{L}][\p{L}' -]{0,38}[\p{L}]$|^[\p{L}]$/u;

function cleanName(name: string, what: string): string {
  const n = name.trim().replace(/\s+/g, " ");
  if (NAME.test(n) && !latinScript(n)) {
    throw new DomainError("invalid_name", `${what} "${name}" must be in Latin letters, as printed on the passport. Ask the traveler how it's spelled there.`, 400);
  }
  if (!NAME.test(n)) {
    throw new DomainError("invalid_name", `${what} "${name}" doesn't look like a name. Use letters only, up to 40 characters.`, 400);
  }

  return n.charAt(0).toUpperCase() + n.slice(1);
}

export interface SearchInput {
  from: AirportCode;
  to: AirportCode;
  date: string;
  returnDate?: string | null;
  party: Party;
  cabin: Cabin;
}

export interface SearchResult {
  from: AirportCode;
  to: AirportCode;
  date: string;
  returnDate: string | null;
  /** Travelers who need a seat (adults and children); infants sit on a lap. */
  passengers: number;
  party: Party;
  cabin: Cabin;
  outbound: Flight[];
  return: Flight[] | null;
}

export interface BookingQuoteInput {
  outboundFlightId: string;
  returnFlightId?: string | null;
  cabin: Cabin;
  passengers: ({ firstName: string; lastName: string; type?: PaxType; bags?: number; meal?: string } & TravelerInput)[];
  /** How the airline reaches the travelers. */
  contact?: { email?: string | null; phone?: string | null } | null;
  /** Travel insurance for every traveler. */
  insurance?: boolean;
  /** Chosen seats per flight id, one per seated traveler (not infants); flights left out get seats side by side. */
  seats?: Record<string, string[]>;
}

type BookingPayload = {
  flights: { flightId: string; direction: "outbound" | "return"; seats: string[] }[];
  cabin: Cabin;
  passengers: { firstName: string; lastName: string; type: PaxType; details: TravelerDetails | null; bags?: number; meal?: Meal }[];
  contact: Contact | null;
  insured?: boolean;
  totalCents: number;
};
type BagsPayload = { paxId: string; bags: number };
type UpgradePayload = { segmentId: string; seats: string[]; priceCents: number };
type MealPayload = { paxId: string; meal: Meal };
type RebookPayload = { segmentId: string; flightId: string; seats: string[] };

/**
 * The support agent's conversation (calls and chats) is kept apart from the
 * assistant's: its own chain of interactions, stored under this key in the same table.
 */
export const supportKey = (sandbox: string) => `${sandbox}#support`;

/** A flight between two countries: travelers' nationality and documents are needed at booking. */
export const isInternational = (f: Flight) => AIRPORT[f.from].country !== AIRPORT[f.to].country;

/** Travelers with a seat of their own: everyone but infants, in passenger order. */
const seatedIds = (b: Booking) => b.passengers.filter((p) => p.type !== "infant").map((p) => p.paxId);

/** A party the airline accepts: an adult on every booking, a lap for every infant, seats for at most four. */
export function checkParty(p: Party) {
  const n = (x: number) => Number.isInteger(x) && x >= 0;
  if (!n(p.adults) || !n(p.children) || !n(p.infants)) {
    throw new DomainError("passengers", "Travelers must be whole numbers.", 400);
  }
  if (p.adults < 1) {
    throw new DomainError(
      "unaccompanied_minor",
      "Children under 12 can't fly alone in this app: every booking needs at least one adult (12 or older).",
      400,
    );
  }
  if (seatedCount(p) > MAX_PASSENGERS) {
    throw new DomainError("passengers", `A booking is for up to ${MAX_PASSENGERS} travelers with seats (adults and children); infants on a lap come on top.`, 400);
  }
  if (p.infants > p.adults) {
    throw new DomainError("infants", "Each infant sits on an adult's lap, so there can't be more infants than adults.", 400);
  }
}

export class AirlineService {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => number = Date.now,
  ) {
    // Another backend (a second dev server) may hold the file for a moment.
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(SCHEMA);
    // Added later: which setup (instructions, tools, voice) a conversation was started with.
    try {
      db.exec("ALTER TABLE conversations ADD COLUMN setup TEXT");
    } catch {
      // already there
    }
    // Added later: traveler type, traveler details and the booking contact (JSON).
    for (const sql of [
      "ALTER TABLE passengers ADD COLUMN type TEXT NOT NULL DEFAULT 'adult'",
      "ALTER TABLE passengers ADD COLUMN details TEXT",
      "ALTER TABLE bookings ADD COLUMN contact TEXT",
      "ALTER TABLE bookings ADD COLUMN insured INTEGER NOT NULL DEFAULT 0",
      // The traveler's IANA time zone, from the browser: "today" is their local date.
      "ALTER TABLE sandboxes ADD COLUMN timezone TEXT",
    ]) {
      try {
        db.exec(sql);
      } catch {
        // already there
      }
    }
  }

  // ── Sandbox ────────────────────────────────────────────────────────────────

  /** The traveler's local date now (UTC until the browser told us its time zone). Never stored: a sandbox lives for weeks. */
  private todayFor(sandbox: string): string {
    this.ensure(sandbox);

    return this.localDate(sandbox);
  }

  private localDate(sandbox: string): string {
    const row = this.db.prepare("SELECT timezone FROM sandboxes WHERE id = ?").get(sandbox);

    return localDate(this.now(), row?.timezone ? String(row.timezone) : null);
  }

  /** Remembers the traveler's IANA time zone (already checked by the caller), so dates follow their calendar. */
  setTimezone(sandbox: string, timezone: string) {
    this.ensure(sandbox);
    this.db.prepare("UPDATE sandboxes SET timezone = ? WHERE id = ? AND timezone IS NOT ?").run(timezone, sandbox, timezone);
  }

  ensure(sandbox: string) {
    const row = this.db.prepare("SELECT today FROM sandboxes WHERE id = ?").get(sandbox);
    if (!row) {
      this.tx(() => this.seed(sandbox));
    } else if (String(row.today) !== this.localDate(sandbox)) {
      // The sample bookings are dated from the day they were made: move them to today's calendar.
      this.tx(() => this.reseed(sandbox));
    }
  }

  private seed(sandbox: string) {
    const today = localDate(this.now(), null);
    this.db.prepare("INSERT OR REPLACE INTO sandboxes (id, revision, today, next_quote) VALUES (?, 1, ?, 1001)").run(sandbox, today);
    this.seedBookings(sandbox, today);
  }

  /** Replaces the sample bookings with fresh ones dated from today; the traveler's own bookings stay. */
  private reseed(sandbox: string) {
    const today = this.localDate(sandbox);
    const codes = SEED_BOOKINGS.map((b) => b.code);
    const marks = codes.map(() => "?").join(", ");
    const seeded = `sandbox_id = ? AND code IN (SELECT code FROM bookings WHERE sandbox_id = ? AND source = 'seed' AND code IN (${marks}))`;
    for (const t of ["passengers", "segments", "seat_assignments", "quotes", "calls"]) {
      this.db.prepare(`DELETE FROM ${t} WHERE ${seeded}`).run(sandbox, sandbox, ...codes);
    }
    this.db.prepare(`DELETE FROM bookings WHERE sandbox_id = ? AND source = 'seed' AND code IN (${marks})`).run(sandbox, ...codes);
    // A cancellation on a flight no booking holds any more is gone with it.
    this.db.prepare("DELETE FROM disruptions WHERE sandbox_id = ? AND flight_id NOT IN (SELECT flight_id FROM segments WHERE sandbox_id = ?)").run(sandbox, sandbox);
    this.db.prepare("UPDATE sandboxes SET today = ?, revision = revision + 1 WHERE id = ?").run(today, sandbox);
    // A code the traveler's own booking took in the meantime keeps theirs.
    const taken = new Set(this.db.prepare("SELECT code FROM bookings WHERE sandbox_id = ?").all(sandbox).map((r) => String(r.code)));
    this.seedBookings(sandbox, today, taken);
  }

  private seedBookings(sandbox: string, today: string, skip: Set<string> = new Set()) {
    for (const s of SEED_BOOKINGS.filter((b) => !skip.has(b.code))) {
      const flights = s.segments.map((seg) => {
        const f = flightsFor(seg.from, seg.to, addDays(today, seg.dayOffset))[seg.slot];
        if (!f) {
          throw new Error(`seed: no flight ${seg.from}-${seg.to} slot ${seg.slot}`);
        }

        return { flight: f, direction: seg.direction };
      });
      const total = flights.reduce((sum, { flight }) => sum + flight.fares[s.cabin] * s.passengers.length, 0);
      this.insertBooking(sandbox, {
        code: s.code,
        source: "seed",
        cabin: s.cabin,
        total,
        passengers: s.passengers.map((p) => ({ firstName: p.first, lastName: p.last, meal: p.meal, bags: p.bags })),
        flights: flights.map(({ flight, direction }) => {
          const picked = pickSeats(flight.aircraft, s.cabin, this.taken(sandbox, flight), s.passengers.length);

          return { flightId: flight.flightId, direction, seats: picked!.seats };
        }),
      });
    }
  }

  reset(sandbox: string) {
    this.tx(() => {
      for (const t of TABLES) {
        this.db.prepare(`DELETE FROM ${t} WHERE sandbox_id = ?`).run(sandbox);
      }
      this.db.prepare("DELETE FROM conversations WHERE sandbox_id = ?").run(supportKey(sandbox));
      this.db.prepare("DELETE FROM sandboxes WHERE id = ?").run(sandbox);
      this.seed(sandbox);
    });

    return this.state(sandbox);
  }

  state(sandbox: string): Snapshot {
    this.ensure(sandbox);
    const row = this.db.prepare("SELECT revision FROM sandboxes WHERE id = ?").get(sandbox)!;
    const booked = this.db
      .prepare("SELECT code, last_name FROM bookings WHERE sandbox_id = ? AND source = 'booked' ORDER BY created_at")
      .all(sandbox);
    const convo = this.conversation(sandbox);
    const support = this.conversation(supportKey(sandbox));

    return {
      revision: Number(row.revision),
      today: this.localDate(sandbox),
      bookedHere: booked.map((b) => ({ code: String(b.code), lastName: String(b.last_name) })),
      call: this.call(sandbox),
      conversation: { exists: convo.interactionId !== null, sessions: convo.sessions },
      supportConversation: { exists: support.interactionId !== null, sessions: support.sessions },
    };
  }

  private bump(sandbox: string) {
    this.db.prepare("UPDATE sandboxes SET revision = revision + 1 WHERE id = ?").run(sandbox);
  }

  private inTx = false;

  /** Runs `run` in one transaction; inside another one it joins it. */
  private tx<T>(run: () => T): T {
    if (this.inTx) {
      return run();
    }
    this.db.exec("BEGIN IMMEDIATE");
    this.inTx = true;
    try {
      const result = run();
      this.db.exec("COMMIT");

      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.inTx = false;
    }
  }

  // ── Flights and seats ──────────────────────────────────────────────────────

  private taken(sandbox: string, flight: Flight): Set<string> {
    const taken = baseTaken(flight.flightId, flight.aircraft);
    for (const r of this.db.prepare("SELECT seat FROM seat_assignments WHERE sandbox_id = ? AND flight_id = ?").all(sandbox, flight.flightId)) {
      taken.add(String(r.seat));
    }

    return taken;
  }

  private cancelled(sandbox: string, flightId: string): string | null {
    const row = this.db.prepare("SELECT reason FROM disruptions WHERE sandbox_id = ? AND flight_id = ?").get(sandbox, flightId);

    return row ? String(row.reason) : null;
  }

  /** The flight as this sandbox sees it: seats left and whether it's cancelled. */
  private view(sandbox: string, flight: Flight): Flight {
    if (flight.legs) {
      const legs = flight.legs.map((l) => this.view(sandbox, l));

      return {
        ...flight,
        legs,
        seatsLeft: { economy: Math.min(...legs.map((l) => l.seatsLeft.economy)), business: Math.min(...legs.map((l) => l.seatsLeft.business)) },
        status: legs.some((l) => l.status === "cancelled") ? "cancelled" : "scheduled",
      };
    }
    const taken = this.taken(sandbox, flight);
    const left = (cabin: Cabin) => allSeats(flight.aircraft, cabin).filter((s) => !taken.has(s)).length;

    return {
      ...flight,
      seatsLeft: { economy: left("economy"), business: left("business") },
      status: this.cancelled(sandbox, flight.flightId) ? "cancelled" : "scheduled",
    };
  }

  private flight(sandbox: string, flightId: string): Flight {
    const f = itineraryById(flightId);
    if (!f) {
      throw new DomainError("unknown_flight", `There's no flight ${flightId}. Use a flight from the search results.`, 404);
    }

    return this.view(sandbox, f);
  }

  private checkDate(sandbox: string, date: string, what: string) {
    if (!isDate(date)) {
      throw new DomainError("invalid_date", `${what} "${date}" isn't a date. Use YYYY-MM-DD.`, 400);
    }
    const today = this.todayFor(sandbox);
    const ahead = daysBetween(today, date);
    if (ahead < 0) {
      throw new DomainError("date_in_past", `${longDate(date)} is in the past.`, 400);
    }
    if (ahead > BOOKING_WINDOW_DAYS) {
      throw new DomainError(
        "date_too_far",
        `${longDate(date)} can't be booked yet: bookings open ${BOOKING_WINDOW_DAYS} days ahead, so the latest date that can be booked now is ${longDate(addDays(today, BOOKING_WINDOW_DAYS))}. ${longDate(date)} can be booked from ${longDate(addDays(date, -BOOKING_WINDOW_DAYS))}, ${daysBetween(today, addDays(date, -BOOKING_WINDOW_DAYS))} days from today.`,
        400,
      );
    }
  }

  private bookable(f: Flight) {
    return f.status === "scheduled" && Date.parse(f.departUtc) - this.now() >= MIN_LEAD_MS;
  }

  search(sandbox: string, input: SearchInput): SearchResult {
    if (input.from === input.to) {
      throw new DomainError("same_airport", "The departure and arrival airports are the same.", 400);
    }
    checkParty(input.party);
    this.checkDate(sandbox, input.date, "The departure date");
    const returnDate = input.returnDate || null;
    if (returnDate) {
      this.checkDate(sandbox, returnDate, "The return date");
      if (returnDate < input.date) {
        throw new DomainError("return_before_outbound", "The return date is before the departure date.", 400);
      }
    }
    const list = (from: AirportCode, to: AirportCode, date: string) => this.itineraries(sandbox, from, to, date);

    return {
      from: input.from,
      to: input.to,
      date: input.date,
      returnDate,
      passengers: seatedCount(input.party),
      party: input.party,
      cabin: input.cabin,
      outbound: list(input.from, input.to, input.date),
      return: returnDate ? list(input.to, input.from, returnDate) : null,
    };
  }

  /** The day's ways from one airport to another: nonstops, or connections when there's no nonstop; not leaving within the hour. */
  private itineraries(sandbox: string, from: AirportCode, to: AirportCode, date: string): Flight[] {
    const nonstop = flightsFor(from, to, date);
    const all = nonstop.length || routeExists(from, to) ? nonstop : connectionsFor(from, to, date);

    return all.map((f) => this.view(sandbox, f)).filter((f) => Date.parse(f.departUtc) - this.now() >= MIN_LEAD_MS);
  }

  /** The cheapest fare for the party on each day of a range (up to a week), for comparing days. */
  compareDays(sandbox: string, input: Omit<SearchInput, "date" | "returnDate"> & { from: AirportCode; startDate: string; endDate: string }) {
    if (input.from === input.to) {
      throw new DomainError("same_airport", "The departure and arrival airports are the same.", 400);
    }
    checkParty(input.party);
    this.checkDate(sandbox, input.startDate, "The first date");
    this.checkDate(sandbox, input.endDate, "The last date");
    const span = daysBetween(input.startDate, input.endDate);
    if (span < 0 || span > 6) {
      throw new DomainError("range", "Compare up to seven days at a time, first date before last.", 400);
    }
    const seats = seatedCount(input.party);
    const days = Array.from({ length: span + 1 }, (_, i) => addDays(input.startDate, i)).map((date) => {
      const ok = this.itineraries(sandbox, input.from, input.to, date).filter((f) => this.bookable(f) && f.seatsLeft[input.cabin] >= seats);
      const best = ok.reduce<Flight | null>((a, f) => (!a || f.fares[input.cabin] < a.fares[input.cabin] ? f : a), null);

      return { date, flights: ok.length, cheapestCents: best ? partyFare(best, input.cabin, input.party) : null, cheapestDepart: best?.depart ?? null };
    });

    return { from: input.from, to: input.to, cabin: input.cabin, party: input.party, days };
  }

  seatMap(sandbox: string, flightId: string): SeatMap {
    const f = this.flight(sandbox, flightId);

    return {
      flightId: f.flightId,
      aircraft: f.aircraft,
      cabins: seatCabins(f.aircraft),
      taken: [...this.taken(sandbox, f)].sort(),
    };
  }

  /** Free seats side by side for a party, as a few suggestions (for the assistant to offer). */
  seatSuggestions(sandbox: string, flightId: string, cabin: Cabin, count: number): string[][] {
    const f = this.flight(sandbox, flightId);
    const taken = this.taken(sandbox, f);
    const out: string[][] = [];
    for (let i = 0; i < 3; i++) {
      const pick = pickSeats(f.aircraft, cabin, taken, count);
      if (!pick || !pick.together) {
        break;
      }
      out.push(pick.seats);
      // Block the whole row so the next suggestion is elsewhere.
      const row = pick.seats[0].replace(/[A-Z]$/, "");
      for (const s of allSeats(f.aircraft, cabin)) {
        if (s.replace(/[A-Z]$/, "") === row) {
          taken.add(s);
        }
      }
    }

    return out;
  }

  /** Validate seats a traveler chose on one flight. */
  checkSeats(sandbox: string, flightId: string, cabin: Cabin, seats: string[], count: number): string[] {
    const f = this.flight(sandbox, flightId);
    const clean = seats.map((s) => s.toUpperCase().replace(/\s/g, ""));
    if (clean.length !== count) {
      throw new DomainError("seat_count", `Pick ${count} seat${count > 1 ? "s" : ""} on ${f.number}, one per traveler.`, 400);
    }
    if (new Set(clean).size !== clean.length) {
      throw new DomainError("seat_twice", "The same seat was picked twice.", 400);
    }
    const taken = this.taken(sandbox, f);
    for (const s of clean) {
      const c = cabinOfSeat(f.aircraft, s);
      if (!c) {
        throw new DomainError("no_such_seat", `There's no seat ${s} on ${f.number}.`, 400);
      }
      if (c !== cabin) {
        throw new DomainError("wrong_cabin", `${s} is in ${cabinLabel(c)}, but this trip is in ${cabinLabel(cabin)}.`, 400);
      }
      if (taken.has(s)) {
        const alt = this.seatSuggestions(sandbox, flightId, cabin, count)[0];
        throw new DomainError(
          "seat_taken",
          `${s} is already taken.${alt ? ` ${alt.join(" and ")} are free${count > 1 ? " side by side" : ""}.` : ""}`,
        );
      }
    }

    return clean;
  }

  // ── Bookings ───────────────────────────────────────────────────────────────

  private insertBooking(
    sandbox: string,
    b: {
      code: string;
      source: "seed" | "booked";
      cabin: Cabin;
      total: number;
      passengers: { firstName: string; lastName: string; meal: Meal; bags: number; type?: PaxType; details?: TravelerDetails | null }[];
      contact?: Contact | null;
      insured?: boolean;
      /** Seats per flight, one per seated traveler (not infants), in passenger order. */
      flights: { flightId: string; direction: "outbound" | "return"; seats: string[] }[];
    },
  ) {
    this.db
      .prepare(
        "INSERT INTO bookings (sandbox_id, code, last_name, source, total_paid, version, next_segment, created_at, contact, insured) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)",
      )
      .run(sandbox, b.code, b.passengers[0].lastName, b.source, b.total, b.flights.length + 1, new Date(this.now()).toISOString(), b.contact ? JSON.stringify(b.contact) : null, b.insured ? 1 : 0);
    b.passengers.forEach((p, i) => {
      this.db
        .prepare("INSERT INTO passengers (sandbox_id, code, pax_id, first_name, last_name, meal, bags, type, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(sandbox, b.code, `P${i + 1}`, p.firstName, p.lastName, p.meal, p.bags, p.type ?? "adult", p.details ? JSON.stringify(p.details) : null);
    });
    const seatedIds = b.passengers.map((p, i) => ({ id: `P${i + 1}`, type: p.type ?? "adult" })).filter((p) => p.type !== "infant").map((p) => p.id);
    b.flights.forEach((f, i) => {
      const segmentId = `S${i + 1}`;
      this.db
        .prepare("INSERT INTO segments (sandbox_id, code, segment_id, direction, flight_id, cabin, status) VALUES (?, ?, ?, ?, ?, ?, 'confirmed')")
        .run(sandbox, b.code, segmentId, f.direction, f.flightId, b.cabin);
      this.assignSeats(sandbox, f.flightId, b.code, segmentId, f.seats, seatedIds);
    });
  }

  /** Seats go to the seated travelers (not infants) in order: seats[i] to paxIds[i]. */
  private assignSeats(sandbox: string, flightId: string, code: string, segmentId: string, seats: string[], paxIds: string[]) {
    seats.forEach((seat, i) => {
      try {
        this.db
          .prepare("INSERT INTO seat_assignments (sandbox_id, flight_id, seat, code, segment_id, pax_id) VALUES (?, ?, ?, ?, ?, ?)")
          .run(sandbox, flightId, seat, code, segmentId, paxIds[i]);
      } catch {
        throw new DomainError("seat_taken", `Seat ${seat} was taken in the meantime. Let's pick seats again.`, 409, true);
      }
    });
  }

  private bookingRow(sandbox: string, code: string) {
    return this.db.prepare("SELECT * FROM bookings WHERE sandbox_id = ? AND code = ?").get(sandbox, code);
  }

  booking(sandbox: string, code: string): Booking {
    this.ensure(sandbox);
    const row = this.bookingRow(sandbox, code);
    if (!row) {
      throw new DomainError("booking_not_found", `There's no booking ${code}.`, 404);
    }
    const passengers: Passenger[] = this.db
      .prepare("SELECT * FROM passengers WHERE sandbox_id = ? AND code = ? ORDER BY pax_id")
      .all(sandbox, code)
      .map((p) => ({
        paxId: String(p.pax_id),
        type: (String(p.type ?? "adult") as PaxType) || "adult",
        firstName: String(p.first_name),
        lastName: String(p.last_name),
        meal: String(p.meal) as Meal,
        bags: Number(p.bags),
        details: p.details ? (JSON.parse(String(p.details)) as TravelerDetails) : null,
      }));
    const segments: Segment[] = this.db
      .prepare("SELECT * FROM segments WHERE sandbox_id = ? AND code = ? ORDER BY CAST(SUBSTR(segment_id, 2) AS INTEGER)")
      .all(sandbox, code)
      .map((s) => {
        const flight = this.flight(sandbox, String(s.flight_id));
        const seats: Record<string, string> = {};
        for (const a of this.db
          .prepare("SELECT seat, pax_id FROM seat_assignments WHERE sandbox_id = ? AND code = ? AND segment_id = ?")
          .all(sandbox, code, String(s.segment_id))) {
          seats[String(a.pax_id)] = String(a.seat);
        }
        let status = String(s.status) as SegmentStatus;
        if (status === "confirmed" && Date.parse(flight.departUtc) <= this.now()) {
          status = "flown";
        }

        return {
          segmentId: String(s.segment_id),
          direction: String(s.direction) as Segment["direction"],
          flight,
          cabin: String(s.cabin) as Cabin,
          seats,
          status,
          replacedBy: s.replaced_by ? String(s.replaced_by) : null,
          disruption: status === "cancelled" ? this.cancelled(sandbox, flight.flightId) : null,
        };
      });
    // Outbound before return; a replaced flight just above the one that replaced it.
    segments.sort(
      (a, b) =>
        (a.direction === b.direction ? 0 : a.direction === "outbound" ? -1 : 1) ||
        (a.status === "replaced" ? -1 : 0) - (b.status === "replaced" ? -1 : 0) ||
        a.flight.departUtc.localeCompare(b.flight.departUtc),
    );
    const live = segments.filter((s) => s.status !== "replaced");
    const status = live.some((s) => s.status === "cancelled")
      ? "disrupted"
      : live.every((s) => s.status === "flown")
        ? "flown"
        : "confirmed";

    return {
      code,
      lastName: String(row.last_name),
      status,
      passengers,
      segments,
      totalPaidCents: Number(row.total_paid),
      version: Number(row.version),
      source: String(row.source) as Booking["source"],
      contact: row.contact ? (JSON.parse(String(row.contact)) as Contact) : null,
      insured: Number(row.insured ?? 0) === 1,
    };
  }

  /**
   * Look a booking up the way a traveler says it, so nobody is asked to spell:
   * case, spaces, accents and a misheard letter or two don't matter. The last
   * name matches loosely (Reed, Read, Reid); the code may be off by one
   * character when the name matches exactly. Two loose matches at once count as none.
   */
  findBooking(sandbox: string, code: string, lastName: string): Booking {
    this.ensure(sandbox);
    const clean = normalizeCode(code);
    if (!latinScript(lastName)) {
      throw new DomainError("last_name_script", `Bookings keep names in Latin letters, as on the passport: call again with "${lastName}" spelled that way, or ask the traveler how it's spelled.`, 400);
    }
    const heard = fold(lastName);
    const rows = this.db.prepare("SELECT code, last_name FROM passengers WHERE sandbox_id = ?").all(sandbox);
    const names = (c: string) => rows.filter((r) => String(r.code) === c).map((r) => fold(String(r.last_name)));
    const codes = [...new Set(rows.map((r) => String(r.code)))];
    const nameClose = (n: string) => n === heard || (heard.length >= 3 && editDistance(n, heard) <= (n.length >= 6 ? 2 : 1)) || sounds(n) === sounds(heard);

    let match: string | null = null;
    if (codes.includes(clean) && names(clean).some(nameClose)) {
      match = clean;
    } else {
      const near = codes.filter((c) => editDistance(c, clean) <= 1 && names(c).includes(heard));
      if (near.length === 1) {
        match = near[0];
      }
    }
    if (!match) {
      throw new DomainError(
        "booking_not_found",
        `I can't find a booking with code ${clean.split("").join(" ")} and last name ${lastName}. Booking codes are six letters and numbers.`,
        404,
      );
    }

    return this.booking(sandbox, match);
  }

  private newCode(sandbox: string): string {
    for (;;) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
      if (/\d/.test(code) && /[A-Z]/.test(code) && !this.bookingRow(sandbox, code)) {
        return code;
      }
    }
  }

  // ── Quotes ─────────────────────────────────────────────────────────────────

  private saveQuote(
    sandbox: string,
    kind: QuoteKind,
    code: string | null,
    payload: unknown,
    view: Omit<Quote, "quoteId" | "kind" | "code" | "expiresAt" | "status">,
    bookingVersion: number | null,
  ): Quote {
    this.ensure(sandbox);

    return this.tx(() => {
      const row = this.db.prepare("SELECT next_quote FROM sandboxes WHERE id = ?").get(sandbox)!;
      const quoteId = `Q${row.next_quote}`;
      const expires = this.now() + QUOTE_TTL_MS;
      this.db.prepare("UPDATE sandboxes SET next_quote = next_quote + 1 WHERE id = ?").run(sandbox);
      this.db
        .prepare(
          "INSERT INTO quotes (sandbox_id, quote_id, kind, code, payload, view, booking_version, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')",
        )
        .run(sandbox, quoteId, kind, code, JSON.stringify(payload), JSON.stringify(view), bookingVersion, expires);

      return { ...view, quoteId, kind, code, expiresAt: new Date(expires).toISOString(), status: "open" };
    });
  }

  quote(sandbox: string, quoteId: string): Quote {
    this.ensure(sandbox);
    const q = this.db.prepare("SELECT * FROM quotes WHERE sandbox_id = ? AND quote_id = ?").get(sandbox, quoteId.trim().toUpperCase());
    if (!q) {
      throw new DomainError("no_quote", `There's no quote ${quoteId}. Make a new quote first.`, 404);
    }
    const expired = q.status === "open" && Number(q.expires_at) < this.now();

    return {
      ...(JSON.parse(String(q.view)) as Quote),
      quoteId: String(q.quote_id),
      kind: String(q.kind) as QuoteKind,
      code: q.code ? String(q.code) : null,
      expiresAt: new Date(Number(q.expires_at)).toISOString(),
      status: expired ? "expired" : (String(q.status) as Quote["status"]),
    };
  }

  quoteBooking(sandbox: string, input: BookingQuoteInput): Quote {
    // Adults first, then children, then infants: seats and laps follow that order.
    const order: Record<PaxType, number> = { adult: 0, child: 1, infant: 2 };
    const passengers = input.passengers
      .map((p, i) => ({
        firstName: cleanName(p.firstName, `Traveler ${i + 1}'s first name`),
        lastName: cleanName(p.lastName, `Traveler ${i + 1}'s last name`),
        type: p.type ?? ("adult" as PaxType),
        input: p as TravelerInput & { bags?: number; meal?: string },
      }))
      .sort((a, b) => order[a.type] - order[b.type]);
    const party: Party = {
      adults: passengers.filter((p) => p.type === "adult").length,
      children: passengers.filter((p) => p.type === "child").length,
      infants: passengers.filter((p) => p.type === "infant").length,
    };
    checkParty(party);
    const count = seatedCount(party);
    const out = this.flight(sandbox, input.outboundFlightId);
    const back = input.returnFlightId ? this.flight(sandbox, input.returnFlightId) : null;
    this.checkDate(sandbox, out.date, "The departure date");
    if (back) {
      this.checkDate(sandbox, back.date, "The return date");
      if (back.from !== out.to || back.to !== out.from) {
        throw new DomainError("return_route", `The return must fly ${city(out.to)} to ${city(out.from)}.`, 400);
      }
      if (Date.parse(back.departUtc) - Date.parse(out.arriveUtc) < 2 * 3600_000) {
        throw new DomainError("return_too_soon", "The return flight leaves before, or too soon after, the outbound lands.", 400);
      }
    }
    // A connection books each of its flights; seats are chosen per flight.
    const flights = [
      ...(out.legs ?? [out]).map((flight) => ({ flight, direction: "outbound" as const })),
      ...(back ? (back.legs ?? [back]).map((flight) => ({ flight, direction: "return" as const })) : []),
    ].map(({ flight, direction }) => {
      if (flight.status === "cancelled") {
        throw new DomainError("flight_cancelled", `${flight.number} on ${shortDate(flight.date)} is cancelled.`);
      }
      if (!this.bookable(flight)) {
        throw new DomainError("too_late", `${flight.number} leaves too soon to book.`);
      }
      const chosen = input.seats?.[flight.flightId];
      if (chosen?.length) {
        return { flight, direction, seats: this.checkSeats(sandbox, flight.flightId, input.cabin, chosen, count) };
      }
      const pick = pickSeats(flight.aircraft, input.cabin, this.taken(sandbox, flight), count);
      if (!pick) {
        throw new DomainError("sold_out", `${flight.number} has fewer than ${count} ${cabinLabel(input.cabin)} seats left.`);
      }

      return { flight, direction, seats: pick.seats };
    });
    const bookings = Number(this.db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE sandbox_id = ?").get(sandbox)!.n);
    if (bookings >= MAX_BOOKINGS) {
      throw new DomainError("booking_limit", "This demo holds a limited number of bookings. Press Reset to start over.");
    }
    const fareCents = partyFare(out, input.cabin, party) + (back ? partyFare(back, input.cabin, party) : 0);
    // Extras: checked bags beyond the cabin's allowance on every flight, meals (free), insurance per traveler.
    const extras = passengers.map((p) => {
      const who = `${p.firstName} ${p.lastName}`;
      const bags = p.input.bags ?? 0;
      if (!Number.isInteger(bags) || bags < 0 || bags > MAX_BAGS || (p.type === "infant" && bags > 0)) {
        throw new DomainError("bag_limit", p.type === "infant" ? `${who} travels on a lap and has no bag allowance of their own.` : `Each traveler can check at most ${MAX_BAGS} bags.`, 400);
      }
      const meal = (p.input.meal ?? (p.type === "child" ? "child" : "standard")) as Meal;
      if (!MEALS.includes(meal)) {
        throw new DomainError("meal", `"${meal}" isn't a meal choice: ${MEALS.join(", ")}.`, 400);
      }

      return { bags, meal };
    });
    const bagCents = flights.length * extras.reduce((sum, e) => sum + Math.max(0, e.bags - FREE_BAGS[input.cabin]) * BAG_PRICE_CENTS, 0);
    const insured = Boolean(input.insurance);
    const insuranceCents = insured ? passengers.length * INSURANCE_CENTS : 0;
    const totalCents = fareCents + bagCents + insuranceCents;
    const trip = { today: this.todayFor(sandbox), first: out.date, last: (back ?? out).date, international: isInternational(out) };
    const travelers = passengers.map((p, i) => ({
      firstName: p.firstName,
      lastName: p.lastName,
      type: p.type,
      details: checkTraveler(`${p.firstName} ${p.lastName}`, p.type, p.input, trip),
      bags: extras[i].bags,
      meal: extras[i].meal,
    }));
    const contact = checkContact(input.contact);
    const payload: BookingPayload = {
      flights: flights.map((f) => ({ flightId: f.flight.flightId, direction: f.direction, seats: f.seats })),
      cabin: input.cabin,
      passengers: travelers,
      contact,
      insured,
      totalCents,
    };
    const extraLines = [
      ...passengers
        .map((p, i) => {
          const bits = [
            extras[i].bags ? `${extras[i].bags} checked bag${extras[i].bags > 1 ? "s" : ""}` : "",
            extras[i].meal !== "standard" && !(p.type === "child" && extras[i].meal === "child") ? `${MEAL_LABEL[extras[i].meal].toLowerCase()} meal` : "",
          ].filter(Boolean);

          return bits.length ? `${p.firstName}: ${bits.join(", ")}` : "";
        })
        .filter(Boolean),
      ...(bagCents ? [`Extra bags ${money(bagCents)}`] : []),
      ...(insured ? [`Travel insurance for ${passengers.length === 1 ? "1 traveler" : `all ${passengers.length} travelers`} ${money(insuranceCents)}`] : []),
    ];

    const names = passengers.map((p) => `${p.firstName} ${p.lastName}`);
    const kidNote = party.children || party.infants
      ? [`Children ${Math.round(CHILD_FARE_SHARE * 100)}% of the adult fare, infants on a lap ${money(INFANT_FEE_CENTS)} per flight; kids' meals for children`]
      : [];
    let seatIndex = 0;
    const seatsOf = passengers.map((p) => (p.type === "infant" ? -1 : seatIndex++));

    return this.saveQuote(
      sandbox,
      "booking",
      null,
      payload,
      {
        title: back ? "Round trip" : "One way",
        lines: [
          ...flights.map(
            (f) =>
              `${flightLine(f.flight)}: seat${count > 1 ? "s" : ""} ${f.seats.map((x) => seatWithPosition(f.flight.aircraft, x)).join(", ")}${count > 1 ? (seatsTogether(f.flight.aircraft, f.seats) ? ", together" : ", apart") : ""}`,
          ),
          `${cabinLabel(input.cabin)} for ${passengers.map((p) => `${p.firstName} ${p.lastName}${p.type === "child" ? " (child)" : p.type === "infant" ? " (infant, on a lap)" : ""}`).join(", ")}`,
          ...kidNote,
          ...[out, back]
            .filter((f): f is Flight => Boolean(f?.layovers?.length))
            .map((f) => `${city(f.from)} to ${city(f.to)}: ${f.layovers!.map((l) => `${duration(l.minutes)} connection in ${city(l.airport)}`).join(", ")}, ${duration(f.durationMin)} in all`),
          ...extraLines,
          `Contact: ${contact.email}, ${contact.phone}`,
          `Total ${money(totalCents)} for ${partyLabel(party)}${bagCents || insuranceCents ? ` (fares ${money(fareCents)})` : ""}`,
        ],
        priceDiffCents: totalCents,
        preview: {
          flights: flights.map((f) => f.flight),
          trip: { outbound: out.flightId, return: back?.flightId ?? null },
          cabin: input.cabin,
          passengers: names.map((name, i) => ({
            name,
            type: passengers[i].type,
            seats: flights.map((f) => (seatsOf[i] < 0 ? null : f.seats[seatsOf[i]])),
          })),
        },
      },
      null,
    );
  }

  /** Segments that can still change: confirmed and not yet flown. */
  private active(b: Booking) {
    return b.segments.filter((s) => s.status === "confirmed").sort((x, y) => x.flight.departUtc.localeCompare(y.flight.departUtc));
  }

  private changeable(sandbox: string, code: string): Booking {
    const b = this.booking(sandbox, normalizeCode(code));
    if (b.status === "flown") {
      throw new DomainError("already_flown", `Booking ${b.code} has already been flown, so nothing on it can change.`);
    }
    if (!this.active(b).length) {
      throw new DomainError("nothing_to_change", `Booking ${b.code} has no upcoming confirmed flights to change.`);
    }

    return b;
  }

  private pax(b: Booking, paxId: string): Passenger {
    const p = b.passengers.find((x) => x.paxId === paxId.toUpperCase());
    if (!p) {
      throw new DomainError("unknown_passenger", `Booking ${b.code} has no passenger ${paxId}. Passengers: ${b.passengers.map((x) => `${x.paxId} ${x.firstName}`).join(", ")}.`, 400);
    }

    return p;
  }

  private bagCost(b: Booking, bags: Record<string, number>): number {
    return this.active(b).reduce(
      (sum, s) => sum + b.passengers.reduce((s2, p) => s2 + Math.max(0, (bags[p.paxId] ?? p.bags) - FREE_BAGS[s.cabin]) * BAG_PRICE_CENTS, 0),
      0,
    );
  }

  quoteBags(sandbox: string, code: string, paxId: string, bags: number): Quote {
    const b = this.changeable(sandbox, code);
    const p = this.pax(b, paxId);
    if (!Number.isInteger(bags) || bags < 0 || bags > MAX_BAGS) {
      throw new DomainError("bag_limit", `Each traveler can check at most ${MAX_BAGS} bags. ${p.firstName} has ${p.bags}.`, 400);
    }
    if (bags === p.bags) {
      throw new DomainError("no_change", `${p.firstName} already has ${bags} checked bag${bags === 1 ? "" : "s"}.`, 400);
    }
    if (bags < p.bags) {
      throw new DomainError(
        "bags_non_refundable",
        `Checked bags already bought aren't refundable, so ${p.firstName} keeps ${p.bags}. Bags can only be added.`,
        400,
      );
    }
    const diff = this.bagCost(b, { [p.paxId]: bags }) - this.bagCost(b, {});
    const flights = this.active(b).map((s) => s.flight.number);

    return this.saveQuote(
      sandbox,
      "bags",
      b.code,
      { paxId: p.paxId, bags } satisfies BagsPayload,
      {
        title: "Checked bags",
        lines: [
          `${p.firstName} ${p.lastName}: ${p.bags} → ${bags} checked bag${bags === 1 ? "" : "s"}`,
          `On ${flights.join(" and ")}`,
          diff > 0 ? `${money(diff)} to pay` : diff < 0 ? `${money(-diff)} refunded to the original payment` : "No charge",
        ],
        priceDiffCents: diff,
        preview: null,
      },
      b.version,
    );
  }

  quoteUpgrade(sandbox: string, code: string, segmentId: string): Quote {
    const b = this.changeable(sandbox, code);
    const s = b.segments.find((x) => x.segmentId === segmentId.toUpperCase());
    if (!s) {
      throw new DomainError("unknown_segment", `Booking ${b.code} has no flight ${segmentId}.`, 400);
    }
    if (s.status !== "confirmed") {
      throw new DomainError("segment_not_active", `${s.flight.number} is ${s.status === "flown" ? "already flown" : s.status}, so it can't be upgraded.`);
    }
    if (s.cabin === "business") {
      throw new DomainError("already_business", `${s.flight.number} is already in Business.`);
    }
    const count = seatedIds(b).length;
    const pick = pickSeats(s.flight.aircraft, "business", this.taken(sandbox, s.flight), count);
    if (!pick) {
      throw new DomainError("business_full", `Business on ${s.flight.number} doesn't have ${count} seat${count > 1 ? "s" : ""} left.`);
    }
    const price = b.passengers.reduce((sum, p) => sum + fareFor(s.flight, "business", p.type) - fareFor(s.flight, "economy", p.type), 0);

    return this.saveQuote(
      sandbox,
      "upgrade",
      b.code,
      { segmentId: s.segmentId, seats: pick.seats, priceCents: price } satisfies UpgradePayload,
      {
        title: "Upgrade to Business",
        lines: [
          `${flightLine(s.flight)}: Economy → Business`,
          `New seat${count > 1 ? "s" : ""} ${pick.seats.join(", ")}${count > 1 ? (pick.together ? " (together)" : " (apart)") : ""}`,
          `${money(price)} to pay${count > 1 ? ` for ${count} travelers` : ""}`,
        ],
        priceDiffCents: price,
        preview: null,
      },
      b.version,
    );
  }

  quoteMeal(sandbox: string, code: string, paxId: string, meal: Meal): Quote {
    const b = this.changeable(sandbox, code);
    const p = this.pax(b, paxId);
    if (p.meal === meal) {
      throw new DomainError("no_change", `${p.firstName} already has the ${MEAL_LABEL[meal].toLowerCase()} meal.`, 400);
    }

    return this.saveQuote(
      sandbox,
      "meal",
      b.code,
      { paxId: p.paxId, meal } satisfies MealPayload,
      {
        title: "Meal",
        lines: [`${p.firstName} ${p.lastName}: ${MEAL_LABEL[p.meal]} → ${MEAL_LABEL[meal]}`, `On ${this.active(b).map((s) => s.flight.number).join(" and ")}`, "No charge"],
        priceDiffCents: 0,
        preview: null,
      },
      b.version,
    );
  }

  // ── Disruptions and rebooking ──────────────────────────────────────────────

  private cancelledSegment(b: Booking, segmentId: string): Segment {
    const s = b.segments.find((x) => x.segmentId === segmentId.toUpperCase());
    if (!s) {
      throw new DomainError("unknown_segment", `Booking ${b.code} has no flight ${segmentId}.`, 400);
    }
    if (s.status !== "cancelled") {
      throw new DomainError(
        "not_disrupted",
        `${s.flight.number} isn't cancelled (it's ${s.status}). Rebooking here is only for cancelled flights.`,
      );
    }

    return s;
  }

  rebookingOptions(sandbox: string, code: string, segmentId: string): { booking: Booking; segment: Segment; options: Flight[] } {
    const b = this.booking(sandbox, normalizeCode(code));
    const s = this.cancelledSegment(b, segmentId);
    const count = seatedIds(b).length;
    const options = [0, 1]
      .flatMap((d) => flightsFor(s.flight.from, s.flight.to, addDays(s.flight.date, d)))
      .map((f) => this.view(sandbox, f))
      .filter((f) => f.flightId !== s.flight.flightId && this.bookable(f) && f.seatsLeft[s.cabin] >= count);

    return { booking: b, segment: s, options };
  }

  quoteRebooking(sandbox: string, code: string, segmentId: string, flightId: string): Quote {
    const { booking: b, segment: s, options } = this.rebookingOptions(sandbox, code, segmentId);
    const f = options.find((o) => o.flightId === flightId);
    if (!f) {
      throw new DomainError(
        "not_an_option",
        `${flightId} isn't one of the replacement flights. The options are ${options.map((o) => `${o.number} on ${shortDate(o.date)} at ${o.depart}`).join(", ") || "none"}.`,
        400,
      );
    }
    const pick = pickSeats(f.aircraft, s.cabin, this.taken(sandbox, f), seatedIds(b).length)!;

    return this.saveQuote(
      sandbox,
      "rebook",
      b.code,
      { segmentId: s.segmentId, flightId: f.flightId, seats: pick.seats } satisfies RebookPayload,
      {
        title: "Rebooking",
        lines: [
          `Cancelled: ${flightLine(s.flight)}`,
          `New: ${flightLine(f)}`,
          `Seat${pick.seats.length > 1 ? "s" : ""} ${pick.seats.join(", ")}${pick.seats.length > 1 ? (pick.together ? " (together)" : " (apart)") : ""}, ${cabinLabel(s.cabin)}`,
          "No charge",
        ],
        priceDiffCents: 0,
        preview: null,
      },
      b.version,
    );
  }

  /**
   * Demo control: the airline cancels a flight and calls the traveler. It never
   * dead-ends: a booking with a cancellation not yet rebooked gets the call
   * again about that one; otherwise the next upcoming flight is cancelled, on
   * the first booking (seeded ones first, K7M2QX first) that still has one.
   */
  disrupt(sandbox: string, code?: string): { booking: Booking; call: IncomingCall } {
    this.ensure(sandbox);
    const seeded = [DISRUPTION_TARGET, ...SEED_BOOKINGS.map((b) => b.code).filter((c) => c !== DISRUPTION_TARGET)];
    const candidates = code ? [normalizeCode(code)] : [...seeded, ...this.state(sandbox).bookedHere.map((b) => b.code)];
    for (const c of candidates) {
      if (!this.bookingRow(sandbox, c)) {
        continue;
      }
      const b = this.booking(sandbox, c);
      const pending = b.segments.find((s) => s.status === "cancelled");
      if (pending) {
        this.tx(() => this.ring(sandbox, b, pending));

        return { booking: b, call: this.call(sandbox)! };
      }
      const s = this.active(b)[0];
      if (!s) {
        continue;
      }
      this.tx(() => {
        this.db.prepare("INSERT OR IGNORE INTO disruptions (sandbox_id, flight_id, reason) VALUES (?, ?, ?)").run(sandbox, s.flight.flightId, DISRUPTION_REASON);
        this.db
          .prepare("UPDATE segments SET status = 'cancelled' WHERE sandbox_id = ? AND flight_id = ? AND status = 'confirmed'")
          .run(sandbox, s.flight.flightId);
        this.db
          .prepare("UPDATE bookings SET version = version + 1 WHERE sandbox_id = ? AND code IN (SELECT code FROM segments WHERE sandbox_id = ? AND flight_id = ?)")
          .run(sandbox, sandbox, s.flight.flightId);
        this.ring(sandbox, b, s);
      });

      return { booking: this.booking(sandbox, b.code), call: this.call(sandbox)! };
    }
    throw new DomainError("nothing_to_disrupt", "Every booking here has been flown or cancelled. Press Reset to start over.");
  }

  /** The airline's call about a cancelled flight starts ringing. */
  private ring(sandbox: string, b: Booking, s: Segment) {
    this.db.prepare("UPDATE calls SET status = 'missed' WHERE sandbox_id = ? AND status = 'ringing'").run(sandbox);
    const first = b.passengers[0];
    const calls = Number(this.db.prepare("SELECT COUNT(*) AS n FROM calls WHERE sandbox_id = ?").get(sandbox)!.n);
    this.db
      .prepare("INSERT INTO calls (sandbox_id, call_id, code, segment_id, to_name, status, rang_at) VALUES (?, ?, ?, ?, ?, 'ringing', ?)")
      .run(sandbox, `C${calls + 1}`, b.code, s.segmentId, `${first.firstName} ${first.lastName}`, this.now() + calls);
    this.bump(sandbox);
  }

  // ── Confirm ────────────────────────────────────────────────────────────────

  /**
   * `minAgeMs`: refuse a quote younger than this. The assistant passes it, so
   * a "yes" said before the review was even presented can't book; a tap on
   * the review's own button doesn't (the traveler is looking at it).
   */
  confirm(sandbox: string, quoteId: string, opts: { minAgeMs?: number } = {}): { quoteId: string; kind: QuoteKind; booking: Booking; message: string } {
    const q = this.quote(sandbox, quoteId);
    const row = this.db.prepare("SELECT * FROM quotes WHERE sandbox_id = ? AND quote_id = ?").get(sandbox, q.quoteId)!;
    if (q.status === "confirmed") {
      // Confirmed before (a double tap, or the assistant and the traveler both): same answer.
      return JSON.parse(String(row.result));
    }
    if (q.status === "expired") {
      throw new DomainError("quote_expired", "That quote has expired. Let's make a fresh one.", 409, true);
    }
    const age = this.now() - (Date.parse(q.expiresAt) - QUOTE_TTL_MS);
    if (opts.minAgeMs && age < opts.minAgeMs) {
      throw new DomainError(
        "review_not_presented",
        "Not booked: the review only just appeared, so the traveler can't have agreed to it yet. Sum it up for them (where, when, price) and ask; confirm after they say yes to that.",
        409,
        true,
      );
    }
    const payload = JSON.parse(String(row.payload));
    if (q.code) {
      const b = this.booking(sandbox, q.code);
      if (b.version !== Number(row.booking_version)) {
        throw new DomainError("stale_quote", `Booking ${b.code} changed after this quote. Let's quote it again.`, 409, true);
      }
    }

    return this.tx(() => {
      let code = q.code;
      let message: string;
      switch (q.kind) {
        case "booking":
          code = this.commitBooking(sandbox, payload as BookingPayload);
          message = "Booked.";
          break;
        case "bags":
          this.commitBags(sandbox, code!, payload as BagsPayload, q.priceDiffCents);
          message = "Bags updated.";
          break;
        case "upgrade":
          this.commitUpgrade(sandbox, code!, payload as UpgradePayload);
          message = "Upgraded to Business.";
          break;
        case "meal":
          this.db.prepare("UPDATE passengers SET meal = ? WHERE sandbox_id = ? AND code = ? AND pax_id = ?").run(payload.meal, sandbox, code, payload.paxId);
          message = "Meal changed.";
          break;
        case "rebook":
          this.commitRebooking(sandbox, code!, payload as RebookPayload);
          message = "Rebooked.";
          break;
      }
      this.db.prepare("UPDATE bookings SET version = version + 1 WHERE sandbox_id = ? AND code = ?").run(sandbox, code);
      const result = { quoteId: q.quoteId, kind: q.kind, booking: this.booking(sandbox, code!), message };
      this.db.prepare("UPDATE quotes SET status = 'confirmed', result = ? WHERE sandbox_id = ? AND quote_id = ?").run(JSON.stringify(result), sandbox, q.quoteId);
      this.bump(sandbox);

      return result;
    });
  }

  private commitBooking(sandbox: string, p: BookingPayload): string {
    for (const f of p.flights) {
      const flight = this.flight(sandbox, f.flightId);
      if (!this.bookable(flight)) {
        throw new DomainError("no_longer_available", `${flight.number} can no longer be booked.`);
      }
      const taken = this.taken(sandbox, flight);
      const lost = f.seats.filter((s) => taken.has(s));
      if (lost.length) {
        throw new DomainError("seat_taken", `Seat ${lost.join(", ")} on ${flight.number} was taken in the meantime. Let's pick seats again.`, 409, true);
      }
    }
    const code = this.newCode(sandbox);
    this.insertBooking(sandbox, {
      code,
      source: "booked",
      cabin: p.cabin,
      total: p.totalCents,
      passengers: p.passengers.map((x) => ({ ...x, meal: x.meal ?? ((x.type === "child" ? "child" : "standard") as Meal), bags: x.bags ?? 0 })),
      contact: p.contact,
      insured: p.insured,
      flights: p.flights,
    });

    return code;
  }

  private commitBags(sandbox: string, code: string, p: BagsPayload, diff: number) {
    this.db.prepare("UPDATE passengers SET bags = ? WHERE sandbox_id = ? AND code = ? AND pax_id = ?").run(p.bags, sandbox, code, p.paxId);
    this.db.prepare("UPDATE bookings SET total_paid = total_paid + ? WHERE sandbox_id = ? AND code = ?").run(diff, sandbox, code);
  }

  private commitUpgrade(sandbox: string, code: string, p: UpgradePayload) {
    const seg = this.db.prepare("SELECT flight_id FROM segments WHERE sandbox_id = ? AND code = ? AND segment_id = ?").get(sandbox, code, p.segmentId)!;
    this.db.prepare("DELETE FROM seat_assignments WHERE sandbox_id = ? AND code = ? AND segment_id = ?").run(sandbox, code, p.segmentId);
    this.assignSeats(sandbox, String(seg.flight_id), code, p.segmentId, p.seats, seatedIds(this.booking(sandbox, code)));
    this.db.prepare("UPDATE segments SET cabin = 'business' WHERE sandbox_id = ? AND code = ? AND segment_id = ?").run(sandbox, code, p.segmentId);
    this.db.prepare("UPDATE bookings SET total_paid = total_paid + ? WHERE sandbox_id = ? AND code = ?").run(p.priceCents, sandbox, code);
  }

  private commitRebooking(sandbox: string, code: string, p: RebookPayload) {
    const b = this.booking(sandbox, code);
    const old = this.cancelledSegment(b, p.segmentId);
    const flight = this.flight(sandbox, p.flightId);
    if (!this.bookable(flight)) {
      throw new DomainError("no_longer_available", `${flight.number} can no longer be booked.`);
    }
    const next = Number(this.bookingRow(sandbox, code)!.next_segment);
    const segmentId = `S${next}`;
    this.db.prepare("UPDATE bookings SET next_segment = next_segment + 1 WHERE sandbox_id = ? AND code = ?").run(sandbox, code);
    this.db
      .prepare("INSERT INTO segments (sandbox_id, code, segment_id, direction, flight_id, cabin, status) VALUES (?, ?, ?, ?, ?, ?, 'confirmed')")
      .run(sandbox, code, segmentId, old.direction, flight.flightId, old.cabin);
    this.assignSeats(sandbox, flight.flightId, code, segmentId, p.seats, seatedIds(b));
    this.db
      .prepare("UPDATE segments SET status = 'replaced', replaced_by = ? WHERE sandbox_id = ? AND code = ? AND segment_id = ?")
      .run(segmentId, sandbox, code, old.segmentId);
    this.db.prepare("DELETE FROM seat_assignments WHERE sandbox_id = ? AND code = ? AND segment_id = ?").run(sandbox, code, old.segmentId);
  }

  // ── The outbound call ──────────────────────────────────────────────────────

  call(sandbox: string): IncomingCall | null {
    const row = this.db.prepare("SELECT * FROM calls WHERE sandbox_id = ? ORDER BY rang_at DESC, CAST(SUBSTR(call_id, 2) AS INTEGER) DESC LIMIT 1").get(sandbox);
    if (!row) {
      return null;
    }
    let status = String(row.status) as IncomingCall["status"];
    if (status === "ringing" && this.now() - Number(row.rang_at) > RING_TIMEOUT_MS) {
      status = "missed";
      this.db.prepare("UPDATE calls SET status = 'missed' WHERE sandbox_id = ? AND call_id = ?").run(sandbox, row.call_id);
    }

    return { callId: String(row.call_id), code: String(row.code), segmentId: String(row.segment_id), status, to: String(row.to_name) };
  }

  answerCall(sandbox: string): { call: IncomingCall; booking: Booking; segment: Segment } {
    const c = this.call(sandbox);
    if (!c || c.status !== "ringing") {
      throw new DomainError("no_call", "Nobody is calling right now.", 409);
    }
    this.db.prepare("UPDATE calls SET status = 'answered' WHERE sandbox_id = ? AND call_id = ?").run(sandbox, c.callId);
    this.bump(sandbox);
    const booking = this.booking(sandbox, c.code);

    return { call: { ...c, status: "answered" }, booking, segment: booking.segments.find((s) => s.segmentId === c.segmentId)! };
  }

  declineCall(sandbox: string) {
    this.db.prepare("UPDATE calls SET status = 'missed' WHERE sandbox_id = ? AND status = 'ringing'").run(sandbox);
    this.bump(sandbox);
  }

  // ── The conversation to resume ─────────────────────────────────────────────

  conversation(sandbox: string): { interactionId: string | null; pendingId: string | null; sessions: number; setup: string | null } {
    const row = this.db.prepare("SELECT * FROM conversations WHERE sandbox_id = ?").get(sandbox);

    return {
      interactionId: row?.interaction_id ? String(row.interaction_id) : null,
      pendingId: row?.pending_id ? String(row.pending_id) : null,
      sessions: Number(row?.sessions ?? 0),
      setup: row?.setup ? String(row.setup) : null,
    };
  }

  /**
   * An interaction was created or resumed for this visitor; it becomes resumable once it connects.
   * `setup` names the instructions, tools and voice it was started with (a resume keeps them).
   */
  issued(sandbox: string, interactionId: string, setup: string | null = null) {
    this.db
      .prepare(
        "INSERT INTO conversations (sandbox_id, interaction_id, pending_id, sessions, setup) VALUES (?, NULL, ?, 0, ?) ON CONFLICT (sandbox_id) DO UPDATE SET pending_id = excluded.pending_id, setup = COALESCE(excluded.setup, conversations.setup)",
      )
      .run(sandbox, interactionId, setup);
  }

  /** The browser reports the interaction connected. Only the one we issued counts. */
  connected(sandbox: string, interactionId: string): boolean {
    const c = this.conversation(sandbox);
    if (c.pendingId !== interactionId) {
      return false;
    }
    this.db
      .prepare("UPDATE conversations SET interaction_id = ?, pending_id = NULL, sessions = sessions + 1 WHERE sandbox_id = ?")
      .run(interactionId, sandbox);
    this.bump(sandbox);

    return true;
  }

  forgetConversation(sandbox: string) {
    this.db.prepare("DELETE FROM conversations WHERE sandbox_id IN (?, ?)").run(sandbox, supportKey(sandbox));
  }

  today(sandbox: string) {
    return this.todayFor(sandbox);
  }

  airportName(code: AirportCode) {
    return `${AIRPORT[code].city} ${AIRPORT[code].name}`;
  }
}
