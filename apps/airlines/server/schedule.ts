// Soniox Air's timetable, fares and seat maps: pure functions of the route and
// the date, so the same search always gives the same flights. Nothing here
// knows about a visitor; the service adds bookings and disruptions on top.
import { AIRPORT, AIRPORTS } from "../fixtures/airports.ts";
import { type AirportCode, type Cabin, type Flight, HUBS, type SeatCabin } from "../shared/types.ts";

// ── Small deterministic helpers ──────────────────────────────────────────────

/** FNV-1a, as a number in [0, 1). */
export function rand(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Final avalanche (murmur3 fmix32), so keys that differ in one character land far apart.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;

  return (h >>> 0) / 2 ** 32;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);

  return d.toISOString().slice(0, 10);
}

/** The date (YYYY-MM-DD) at `ms` in an IANA time zone, or in UTC. */
export function localDate(ms: number, timezone: string | null): string {
  if (!timezone) {
    return new Date(ms).toISOString().slice(0, 10);
  }

  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Minutes the zone is ahead of UTC at that instant. */
function offsetMin(tz: string, utcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"));

  return Math.round((asUtc - Math.floor(utcMs / 60_000) * 60_000) / 60_000);
}

export function localToUtc(date: string, time: string, tz: string): number {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const first = guess - offsetMin(tz, guess) * 60_000;

  return guess - offsetMin(tz, first) * 60_000;
}

export function utcToLocal(utcMs: number, tz: string): { date: string; time: string } {
  const local = new Date(utcMs + offsetMin(tz, utcMs) * 60_000);

  return {
    date: local.toISOString().slice(0, 10),
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
  };
}

// ── Routes ───────────────────────────────────────────────────────────────────

export function distanceKm(from: AirportCode, to: AirportCode): number {
  const a = AIRPORT[from];
  const b = AIRPORT[to];
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;

  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Block time: cruise at ~830 km/h plus taxi, climb and descent, to 5 minutes. */
export function durationMin(from: AirportCode, to: AirportCode): number {
  return Math.round((distanceKm(from, to) / 830) * 12 + 7) * 5;
}

const SHORT_HAUL = 3000;

export function aircraftFor(km: number) {
  return km < SHORT_HAUL ? "Airbus A321neo" : "Boeing 787-9";
}

export function seatCabins(aircraft: string): SeatCabin[] {
  if (aircraft === "Airbus A321neo") {
    return [
      { cabin: "business", layout: ["A", "C", null, "D", "F"], rows: range(1, 4) },
      { cabin: "economy", layout: ["A", "B", "C", null, "D", "E", "F"], rows: range(7, 30) },
    ];
  }

  return [
    { cabin: "business", layout: ["A", "C", null, "D", "G", null, "H", "K"], rows: range(1, 6) },
    { cabin: "economy", layout: ["A", "B", "C", null, "D", "E", "F", null, "G", "H", "K"], rows: range(10, 36) },
  ];
}

function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export function allSeats(aircraft: string, cabin?: Cabin): string[] {
  return seatCabins(aircraft)
    .filter((c) => !cabin || c.cabin === cabin)
    .flatMap((c) => c.rows.flatMap((row) => c.layout.filter((l): l is string => l !== null).map((l) => `${row}${l}`)));
}

export function cabinOfSeat(aircraft: string, seat: string): Cabin | null {
  for (const c of seatCabins(aircraft)) {
    const m = /^(\d+)([A-Z])$/.exec(seat);
    if (m && c.rows.includes(Number(m[1])) && c.layout.includes(m[2])) {
      return c.cabin;
    }
  }

  return null;
}

/** Seats other travelers hold on this flight, before any booking in a sandbox. */
export function baseTaken(flightId: string, aircraft: string): Set<string> {
  const load = 0.45 + rand(`${flightId}:load`) * 0.3;
  const taken = new Set<string>();
  for (const c of seatCabins(aircraft)) {
    const cabinLoad = c.cabin === "business" ? load - 0.15 : load;
    for (const seat of allSeats(aircraft, c.cabin)) {
      if (rand(`${flightId}:${seat}`) < cabinLoad) {
        taken.add(seat);
      }
    }
  }

  return taken;
}

/**
 * `count` free seats in `cabin`, side by side when possible: first a run of
 * adjacent seats within one block, then the same row across an aisle, then
 * any free seats front to back.
 */
export function pickSeats(aircraft: string, cabin: Cabin, taken: Set<string>, count: number): { seats: string[]; together: boolean } | null {
  const c = seatCabins(aircraft).find((x) => x.cabin === cabin);
  if (!c) {
    return null;
  }
  const blocks: string[][] = [[]];
  for (const l of c.layout) {
    if (l === null) {
      blocks.push([]);
    } else {
      blocks[blocks.length - 1].push(l);
    }
  }
  // Rows from the front, but skip the very first row so families aren't all on row 1.
  const rows = [...c.rows.slice(1), c.rows[0]];
  for (const row of rows) {
    for (const block of blocks) {
      for (let i = 0; i + count <= block.length; i++) {
        const run = block.slice(i, i + count).map((l) => `${row}${l}`);
        if (run.every((s) => !taken.has(s))) {
          return { seats: run, together: true };
        }
      }
    }
  }
  for (const row of rows) {
    const free = c.layout.filter((l): l is string => l !== null).map((l) => `${row}${l}`).filter((s) => !taken.has(s));
    if (free.length >= count) {
      return { seats: free.slice(0, count), together: count > 1 ? false : true };
    }
  }
  const free = allSeats(aircraft, cabin).filter((s) => !taken.has(s));

  return free.length >= count ? { seats: free.slice(0, count), together: count === 1 } : null;
}

export type SeatPosition = "window" | "middle" | "aisle";

/** Where a seat is in its row: by the window, on an aisle, or in between. Null if there's no such seat. */
export function seatPosition(aircraft: string, seat: string): SeatPosition | null {
  const m = /^(\d+)([A-Z])$/.exec(seat);
  const c = m && seatCabins(aircraft).find((x) => x.rows.includes(Number(m[1])) && x.layout.includes(m[2]));
  if (!m || !c) {
    return null;
  }
  const i = c.layout.indexOf(m[2]);
  if (i === 0 || i === c.layout.length - 1) {
    return "window";
  }

  return c.layout[i - 1] === null || c.layout[i + 1] === null ? "aisle" : "middle";
}

/** "12D (aisle)" */
export const seatWithPosition = (aircraft: string, seat: string) => `${seat} (${seatPosition(aircraft, seat) ?? "seat"})`;

/** Whether these seats sit next to each other (same row, same block, consecutive). */
export function seatsTogether(aircraft: string, seats: string[]): boolean {
  if (seats.length < 2) {
    return true;
  }
  const rows = new Set(seats.map((s) => s.replace(/[A-Z]$/, "")));
  if (rows.size !== 1) {
    return false;
  }
  const row = Number(seats[0].replace(/[A-Z]$/, ""));
  const cabin = seatCabins(aircraft).find((c) => c.rows.includes(row) && c.layout.includes(seats[0].slice(-1)));
  if (!cabin) {
    return false;
  }
  const positions = seats.map((s) => cabin.layout.indexOf(s.slice(-1))).sort((a, b) => a - b);

  return positions.every((p, i) => i === 0 || p === positions[i - 1] + 1);
}

// ── Timetable ────────────────────────────────────────────────────────────────

/** Longest nonstop Soniox Air flies (a 787-9 with a full load). */
export const MAX_NONSTOP_KM = 15_500;
/** Two airports that aren't hubs connect directly only when they're this close. */
const NEIGHBOUR_KM = 2_500;
/** Within one country (domestic and transcontinental flights), a little further. */
const DOMESTIC_KM = 4_500;

const isHub = (code: AirportCode) => (HUBS as readonly string[]).includes(code);

/**
 * Whether Soniox Air flies a route nonstop: hub to hub; a hub to any airport in range;
 * otherwise only between neighbours (or within one country). No connections are sold.
 */
export function routeExists(from: AirportCode, to: AirportCode): boolean {
  if (from === to || !AIRPORT[from] || !AIRPORT[to]) {
    return false;
  }
  const km = distanceKm(from, to);
  if (km > MAX_NONSTOP_KM) {
    return false;
  }
  if (isHub(from) || isHub(to)) {
    return true;
  }

  return km <= NEIGHBOUR_KM || (AIRPORT[from].country === AIRPORT[to].country && km <= DOMESTIC_KM);
}

/** Where Soniox Air flies nonstop from an airport, nearest first. */
export function nonstopFrom(from: AirportCode): AirportCode[] {
  return AIRPORTS.map((a) => a.code)
    .filter((to) => routeExists(from, to))
    .sort((a, b) => distanceKm(from, a) - distanceKm(from, b));
}

// Flight numbers: the hub-to-hub routes keep SX100–SX459 (4 per route, as when there were only hubs);
// every other route gets one number per daily flight from SX460 up, so every number has at most 4 digits.
const HUB_PAIRS: [AirportCode, AirportCode][] = HUBS.flatMap((a) => HUBS.filter((b) => b !== a).map((b): [AirportCode, AirportCode] => [a, b]));
const OTHER_PAIRS: [AirportCode, AirportCode][] = AIRPORTS.flatMap((a) =>
  AIRPORTS.filter((b) => b.code !== a.code && !(isHub(a.code) && isHub(b.code)) && routeExists(a.code, b.code)).map((b): [AirportCode, AirportCode] => [a.code, b.code]),
);
const pairKey = (a: AirportCode, b: AirportCode) => `${a}-${b}`;
const NUMBER_BASE = new Map<string, { base: number; per: number }>();
HUB_PAIRS.forEach((p, i) => NUMBER_BASE.set(pairKey(...p), { base: 100 + i * 4, per: 4 }));
let nextNumber = 100 + HUB_PAIRS.length * 4;
for (const p of OTHER_PAIRS) {
  const per = routeTimes(...p).length;
  NUMBER_BASE.set(pairKey(...p), { base: nextNumber, per });
  nextNumber += per;
}
/** The highest flight number in use (a test keeps it at 4 digits, like a real airline's). */
export const MAX_FLIGHT_NUMBER = nextNumber - 1;
const BY_NUMBER = new Map<number, [AirportCode, AirportCode]>();
for (const p of [...HUB_PAIRS, ...OTHER_PAIRS]) {
  const n = NUMBER_BASE.get(pairKey(...p))!;
  for (let k = 0; k < n.per; k++) {
    BY_NUMBER.set(n.base + k, p);
  }
}

function slotsFor(km: number): string[] {
  if (km < SHORT_HAUL) {
    return ["06:40", "09:55", "13:20", "17:05", "20:35"];
  }
  if (km < 7000) {
    return ["07:50", "11:35", "15:45", "22:10"];
  }

  return ["01:25", "09:40", "13:55", "22:50"];
}

/** Daily departure times for a route, fixed per route, a few minutes off the template: 3 or 4 between hubs, 2 or 3 from a hub, 1 or 2 otherwise. */
function routeTimes(from: AirportCode, to: AirportCode): string[] {
  const km = distanceKm(from, to);
  const slots = slotsFor(km);
  const r = rand(`${from}${to}:count`);
  const keep =
    isHub(from) && isHub(to) ? (slots.length === 5 ? 4 : 3 + Math.floor(r * 2)) : isHub(from) || isHub(to) ? 2 + Math.floor(r * 2) : 1 + Math.floor(r * 2);
  // Drop slots until `keep` are left; each try has its own key, so a repeat can't loop forever.
  const drop = new Set<number>();
  for (let n = 0; slots.length - drop.size > keep; n++) {
    drop.add(Math.floor(rand(`${from}${to}:drop${n}`) * slots.length));
  }

  return slots
    .filter((_, i) => !drop.has(i))
    .map((t) => {
      const [h, m] = t.split(":").map(Number);
      const total = h * 60 + m + Math.round((rand(`${from}${to}:${t}`) - 0.5) * 30 / 5) * 5;

      return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
    });
}

/** How many flights a day a route has (for tests). */
export const routeTimesCount = (from: AirportCode, to: AirportCode) => routeTimes(from, to).length;

const roundFare = (dollars: number) => (Math.max(1, Math.round(dollars / 10)) * 10 - 1) * 100;

/** The day's flights on a route, by departure time. `seatsLeft` and `status` are filled in by the service. */
export function flightsFor(from: AirportCode, to: AirportCode, date: string): Flight[] {
  const numbers = NUMBER_BASE.get(pairKey(from, to));
  if (!numbers || !isDate(date)) {
    return [];
  }
  const km = distanceKm(from, to);
  const minutes = durationMin(from, to);
  const aircraft = aircraftFor(km);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const dayFactor = [1.1, 1.0, 0.9, 0.9, 1.0, 1.15, 1.05][weekday];
  const base = 49 + km * 0.075;

  return routeTimes(from, to).map((depart, slot) => {
    const number = `SX${numbers.base + slot}`;
    const flightId = `${number}-${date}`;
    const departUtc = localToUtc(date, depart, AIRPORT[from].tz);
    const arriveUtc = departUtc + minutes * 60_000;
    const arrival = utcToLocal(arriveUtc, AIRPORT[to].tz);
    const hour = Number(depart.slice(0, 2));
    const timeFactor = hour < 8 || hour >= 21 ? 0.85 : hour >= 16 ? 1.1 : 1.0;
    const economy = base * dayFactor * timeFactor * (0.92 + rand(`${flightId}:fare`) * 0.16);

    return {
      flightId,
      number,
      from,
      to,
      date,
      depart,
      arriveDate: arrival.date,
      arrive: arrival.time,
      departUtc: new Date(departUtc).toISOString(),
      arriveUtc: new Date(arriveUtc).toISOString(),
      durationMin: minutes,
      aircraft,
      fares: { economy: roundFare(economy), business: roundFare(economy * 3.4) },
      seatsLeft: { economy: 0, business: 0 },
      status: "scheduled",
    };
  });
}

/** The flight with this id, or null if there is no such flight. */
export function flightById(flightId: string): Flight | null {
  const m = /^SX(\d{3,4})-(\d{4}-\d{2}-\d{2})$/.exec(flightId);
  if (!m) {
    return null;
  }
  const pair = BY_NUMBER.get(Number(m[1]));
  if (!pair) {
    return null;
  }

  return flightsFor(pair[0], pair[1], m[2]).find((f) => f.flightId === flightId) ?? null;
}

// ── Connections ──────────────────────────────────────────────────────────────

/** Shortest and longest wait between connecting flights. */
export const MIN_CONNECTION_MIN = 75;
export const MAX_CONNECTION_MIN = 10 * 60;
/** Connecting fares are a little cheaper than the flights bought apart. */
const CONNECTION_FARE_SHARE = 0.85;
const LEG_SEPARATOR = "+";

/** One trip made of several nonstop flights, as one Flight with `legs` and `layovers`. Its id joins the legs' ids with "+". */
export function connection(legs: Flight[]): Flight {
  const first = legs[0];
  const last = legs[legs.length - 1];
  const fare = (cabin: Cabin) => roundFare((legs.reduce((sum, l) => sum + l.fares[cabin], 0) / 100) * CONNECTION_FARE_SHARE);

  return {
    flightId: legs.map((l) => l.flightId).join(LEG_SEPARATOR),
    number: legs.map((l) => l.number).join(" · "),
    from: first.from,
    to: last.to,
    date: first.date,
    depart: first.depart,
    arriveDate: last.arriveDate,
    arrive: last.arrive,
    departUtc: first.departUtc,
    arriveUtc: last.arriveUtc,
    durationMin: Math.round((Date.parse(last.arriveUtc) - Date.parse(first.departUtc)) / 60_000),
    aircraft: first.aircraft,
    fares: { economy: fare("economy"), business: fare("business") },
    seatsLeft: { economy: 0, business: 0 },
    status: "scheduled",
    legs,
    layovers: legs.slice(1).map((l, i) => ({ airport: l.from, minutes: Math.round((Date.parse(l.departUtc) - Date.parse(legs[i].arriveUtc)) / 60_000) })),
  };
}

/** A nonstop or a connection by id, or null. */
export function itineraryById(id: string): Flight | null {
  const parts = id.split(LEG_SEPARATOR);
  if (parts.length === 1) {
    return flightById(id);
  }
  const legs = parts.map(flightById);
  if (parts.length > 3 || legs.some((l) => !l)) {
    return null;
  }
  for (let i = 1; i < legs.length; i++) {
    const wait = (Date.parse(legs[i]!.departUtc) - Date.parse(legs[i - 1]!.arriveUtc)) / 60_000;
    if (legs[i]!.from !== legs[i - 1]!.to || wait < MIN_CONNECTION_MIN || wait > MAX_CONNECTION_MIN) {
      return null;
    }
  }

  return connection(legs as Flight[]);
}

/** The first flight from `from` to `to` leaving in the connection window after `arriveUtc` (that day or the next at `from`). */
function nextConnecting(from: AirportCode, to: AirportCode, arriveUtc: string, localDate: string): Flight | null {
  const earliest = Date.parse(arriveUtc) + MIN_CONNECTION_MIN * 60_000;
  const latest = Date.parse(arriveUtc) + MAX_CONNECTION_MIN * 60_000;

  return (
    [...flightsFor(from, to, localDate), ...flightsFor(from, to, addDays(localDate, 1))].find(
      (f) => Date.parse(f.departUtc) >= earliest && Date.parse(f.departUtc) <= latest,
    ) ?? null
  );
}

/** Whether a trip between two airports is possible at all: nonstop, or with one or two stops at hubs. */
export function reachable(from: AirportCode, to: AirportCode): boolean {
  return (
    routeExists(from, to) ||
    HUBS.some((h) => h !== from && h !== to && routeExists(from, h) && (routeExists(h, to) || HUBS.some((h2) => h2 !== h && h2 !== to && routeExists(h, h2) && routeExists(h2, to))))
  );
}

/**
 * Connections for a day when there's no nonstop: one stop at a hub, or two when one won't do.
 * The quickest few, shown by departure time.
 */
export function connectionsFor(from: AirportCode, to: AirportCode, date: string, max = 4): Flight[] {
  if (from === to || routeExists(from, to)) {
    return [];
  }
  const found: Flight[] = [];
  for (const h of HUBS) {
    if (h === from || h === to || !routeExists(from, h) || !routeExists(h, to)) {
      continue;
    }
    for (const f1 of flightsFor(from, h, date)) {
      const f2 = nextConnecting(h, to, f1.arriveUtc, f1.arriveDate);
      if (f2) {
        found.push(connection([f1, f2]));
      }
    }
  }
  if (!found.length) {
    for (const h1 of HUBS) {
      if (h1 === from || h1 === to || !routeExists(from, h1)) {
        continue;
      }
      for (const h2 of HUBS) {
        if (h2 === h1 || h2 === from || h2 === to || !routeExists(h1, h2) || !routeExists(h2, to)) {
          continue;
        }
        for (const f1 of flightsFor(from, h1, date)) {
          const f2 = nextConnecting(h1, h2, f1.arriveUtc, f1.arriveDate);
          const f3 = f2 && nextConnecting(h2, to, f2.arriveUtc, f2.arriveDate);
          if (f2 && f3) {
            found.push(connection([f1, f2, f3]));
          }
        }
      }
    }
  }
  // The quickest per first flight, then the quickest few overall.
  const best = new Map<string, Flight>();
  for (const f of found) {
    const prev = best.get(f.legs![0].flightId);
    if (!prev || f.durationMin < prev.durationMin) {
      best.set(f.legs![0].flightId, f);
    }
  }

  return [...best.values()]
    .sort((a, b) => a.durationMin - b.durationMin)
    .slice(0, max)
    .sort((a, b) => a.departUtc.localeCompare(b.departUtc));
}
