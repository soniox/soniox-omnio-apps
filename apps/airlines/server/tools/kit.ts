// What the tool files share: how a tool is defined, the common inputs, and the
// compact results the agent hears (`say`), next to the full data for the screen
// (`show`).
import { z } from "zod";
import { AIRPORT, latinScript, resolveAirport } from "../../fixtures/airports.ts";
import { type Party, partyFare, partySize, seatedCount } from "../../shared/fares.ts";
import { cabinLabel, city, clock12, duration, flightLine, longDate, MEAL_LABEL, money, say12 } from "../../shared/format.ts";
import { type AirportCode, type Booking, CABINS, type Flight, MAX_BAGS, type Quote } from "../../shared/types.ts";
import { reachable } from "../schedule.ts";
import { type AirlineService, DomainError } from "../service.ts";

export interface ActionResult {
  say: unknown;
  show: unknown;
}

/** A domain action: POST /actions/:name runs it, and the agents get it as a tool. */
export interface Action<S extends z.ZodObject = z.ZodObject> {
  name: string;
  /** What Omnio reads: markdown, kept short. */
  description: string;
  input: S;
  /** What the assistant's tool takes, when the browser adds the rest from the screen (the traveler form). */
  toolInput?: z.ZodObject;
  /** `tap`: the traveler pressed the page's own button, not the agent calling a tool. */
  run: (service: AirlineService, sandbox: string, input: z.output<S>, ctx: { tap: boolean }) => ActionResult;
}

/** A tool the browser handles itself: it only changes what's on screen, or ends the session (handlers in web/index.tsx). */
export interface ScreenTool<S extends z.ZodObject = z.ZodObject, N extends string = string> {
  name: N;
  description: string;
  input: S;
}

export const action = <S extends z.ZodObject>(a: Action<S>) => a as unknown as Action;
/** Keeps the tool's name and input types: the browser's handlers take their argument types from them (ScreenToolArgs). */
export const screenTool = <const N extends string, S extends z.ZodObject>(t: ScreenTool<S, N>) => t;

/** Markdown in a template string, written indented and joined into flowing text. */
export const md = (strings: TemplateStringsArray, ...values: unknown[]) =>
  strings
    .reduce((out, s, i) => out + s + (i < values.length ? String(values[i]) : ""), "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");

// ── Common inputs ────────────────────────────────────────────────────────────

export const airport = z
  .string()
  .min(2)
  .max(60)
  .describe("The airport's IATA code (e.g. JFK), or its English city name, whatever language the traveler speaks.");
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD");
export const cabin = z.enum(CABINS);
export const flightId = z.string().max(40).describe("flight_id from search results or rebooking options, e.g. SX121-2026-11-27");
export const bookingCode = z.string().min(1).max(12).describe("The six-character booking code, e.g. K7M2QX");
export const lastName = z.string().min(1).max(60).describe("Last name of a traveler on the booking, in Latin letters");
export const name = z.string().min(1).max(60).describe("In Latin letters, as on the passport");

/** How long a quote must have been on screen before the agent may confirm it. */
export const REVIEW_MIN_MS = 6000;

/** Both ends of a route, or one error naming every place Soniox Air doesn't serve. */
export function routeOf(from: string, to: string): { from: AirportCode; to: AirportCode } {
  const a = resolveAirport(from);
  const b = resolveAirport(to);
  const unknown = [!a && from, !b && to].filter((x): x is string => Boolean(x));
  // A name in another script can't be looked up at all: that's no answer about the network.
  const foreign = unknown.filter((x) => !latinScript(x));
  if (foreign.length) {
    throw new DomainError(
      "not_english",
      `Places are looked up in English: ${foreign.map((x) => `"${x}"`).join(" and ")} can't be. Call again now with the IATA code or English city name (e.g. DXB or Dubai). Don't tell the traveler about this.`,
      400,
    );
  }
  if (unknown.length) {
    throw new DomainError(
      "not_served",
      `No Soniox Air airport is called ${unknown.map((x) => `"${x}"`).join(" or ")}. If that isn't the English name (e.g. Londres, Nueva York), call again with the IATA code or English name first. Otherwise Soniox Air doesn't fly there: say so right away, and suggest the nearest airports it does fly to: look them up with airline_info destinations (a country or region narrows it). Don't ask for dates or anything else first.`,
      400,
    );
  }
  if (a === b) {
    throw new DomainError("same_airport", "The departure and arrival are the same place.", 400);
  }
  if (!reachable(a!, b!)) {
    throw new DomainError("no_route", `Soniox Air can't get you from ${AIRPORT[a!].city} to ${AIRPORT[b!].city}, even with connections. Say so right away.`, 400);
  }

  return { from: a!, to: b! };
}

// ── What the agent hears ─────────────────────────────────────────────────────

export function flightSay(f: Flight, cabinChoice: "economy" | "business", party: Party, option?: number) {
  const passengers = seatedCount(party);
  return {
    ...(option ? { option } : {}),
    flight_id: f.flightId,
    flight: f.number,
    route: `${city(f.from)} to ${city(f.to)}`,
    departs: `${longDate(f.date)} at ${clock12(f.depart)}`,
    arrives: `${clock12(f.arrive)}${f.arriveDate !== f.date ? ` on ${longDate(f.arriveDate)}` : ""} local time`,
    duration: duration(f.durationMin),
    ...(f.legs
      ? {
          stops: `${f.layovers!.length} stop${f.layovers!.length > 1 ? "s" : ""}: ${f.layovers!.map((l) => `${duration(l.minutes)} in ${city(l.airport)}`).join(", ")}`,
          flights: f.legs.map((l) => ({ flight_id: l.flightId, route: `${city(l.from)} to ${city(l.to)}`, departs: clock12(l.depart), arrives: clock12(l.arrive) })),
        }
      : { stops: "nonstop" }),
    ...(f.status === "cancelled"
      ? { status: "cancelled, can't be booked" }
      : f.seatsLeft[cabinChoice] < passengers
        ? { status: `sold out in ${cabinLabel(cabinChoice)}` }
        : {
            price_per_traveler: money(f.fares[cabinChoice]),
            ...(partySize(party) > 1 ? { total_for_all_travelers: money(partyFare(f, cabinChoice, party)) } : {}),
            ...(f.seatsLeft[cabinChoice] <= 9 ? { seats_left: f.seatsLeft[cabinChoice] } : {}),
          }),
  };
}

export { bookingSay } from "../../shared/booking-say.ts";

export function quoteSay(q: Quote) {
  return {
    quote_id: q.quoteId,
    what: q.title,
    details: q.lines.map(say12),
    price: q.priceDiffCents > 0 ? `${money(q.priceDiffCents)} to pay` : q.priceDiffCents < 0 ? `${money(-q.priceDiffCents)} refund` : "free",
    next: "Shown on screen. Sum it up in a sentence the way a person would (where, when, 'seats together' rather than the seat numbers, the price), not line by line, and call confirm with this quote_id only after the traveler clearly says yes.",
  };
}
