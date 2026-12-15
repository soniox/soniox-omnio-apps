// Every visitor's sandbox starts with these bookings. Dates are relative to the
// sandbox's "today", so the trips are always upcoming (or, for Okafor, just
// flown). `slot` picks the day's n-th departure on the route.
import type { AirportCode, Cabin, Meal } from "../shared/types.ts";

export interface SeedBooking {
  code: string;
  cabin: Cabin;
  passengers: { first: string; last: string; meal: Meal; bags: number }[];
  segments: { direction: "outbound" | "return"; from: AirportCode; to: AirportCode; dayOffset: number; slot: number }[];
  /** What the hint rail suggests trying with it. */
  hint: string;
}

export const SEED_BOOKINGS: SeedBooking[] = [
  {
    code: "K7M2QX",
    cabin: "economy",
    passengers: [
      { first: "Nora", last: "Reed", meal: "standard", bags: 1 },
      { first: "Eli", last: "Reed", meal: "standard", bags: 0 },
    ],
    segments: [
      { direction: "outbound", from: "LHR", to: "JFK", dayOffset: 3, slot: 1 },
      { direction: "return", from: "JFK", to: "LHR", dayOffset: 10, slot: 2 },
    ],
    hint: "Add a bag for Eli, upgrade the flight out, a vegetarian meal for Nora",
  },
  {
    code: "P4T9LA",
    cabin: "business",
    passengers: [{ first: "Kenji", last: "Tanaka", meal: "standard", bags: 2 }],
    segments: [{ direction: "outbound", from: "HND", to: "SIN", dayOffset: 5, slot: 0 }],
    hint: "Already in Business: ask for an upgrade anyway, or change the meal",
  },
  {
    code: "D2V8RN",
    cabin: "economy",
    passengers: [{ first: "Layla", last: "Haddad", meal: "halal", bags: 3 }],
    segments: [{ direction: "outbound", from: "DXB", to: "CDG", dayOffset: 1, slot: 1 }],
    hint: "Already has 3 bags: try adding a fourth",
  },
  {
    code: "B9F3WE",
    cabin: "economy",
    passengers: [
      { first: "Petra", last: "Novak", meal: "vegetarian", bags: 1 },
      { first: "Tomas", last: "Novak", meal: "standard", bags: 1 },
    ],
    segments: [
      { direction: "outbound", from: "AMS", to: "LAX", dayOffset: 7, slot: 0 },
      { direction: "return", from: "LAX", to: "AMS", dayOffset: 14, slot: 1 },
    ],
    hint: "Upgrade just the return, or drop a bag and get a refund",
  },
  {
    code: "H5C1ZU",
    cabin: "economy",
    passengers: [{ first: "Daniel", last: "Okafor", meal: "standard", bags: 1 }],
    segments: [{ direction: "outbound", from: "IST", to: "FRA", dayOffset: -6, slot: 0 }],
    hint: "Flown last week: try to change anything",
  },
];

/** The booking the "Simulate disruption" control cancels a flight on, and who the airline calls. */
export const DISRUPTION_TARGET = "K7M2QX";

export const DISRUPTION_REASON = "a technical fault with the aircraft";

/** An unanswered call stops ringing after this long. */
export const RING_TIMEOUT_MS = 45_000;

/** A quote can be confirmed for this long. */
export const QUOTE_TTL_MS = 15 * 60_000;

/** Flights leaving sooner than this can't be booked or rebooked onto. */
export const MIN_LEAD_MS = 60 * 60_000;

/** Checked bags each passenger may have on a flight at no charge, by cabin. */
export const FREE_BAGS = { economy: 0, business: 2 } as const;
export const BAG_PRICE_CENTS = 4500;
/** Travel insurance at booking, per traveler and trip: cancellation for illness, medical cover abroad, lost bags. */
export const INSURANCE_CENTS = 3900;

/** At most this many bookings per sandbox (seeded ones included). */
export const MAX_BOOKINGS = 25;
