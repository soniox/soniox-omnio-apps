// Domain types for the airline app, shared by server, browser and tests.
// Money is always integer cents (USD). Dates are YYYY-MM-DD, times HH:MM,
// both local to the airport they belong to.

/** The first ten are Soniox Air's hubs. */
export const AIRPORT_CODES = [
  "LHR",
  "CDG",
  "FRA",
  "AMS",
  "IST",
  "DXB",
  "JFK",
  "LAX",
  "SIN",
  "HND",
  "MAD",
  "BCN",
  "LIS",
  "FCO",
  "MXP",
  "ZRH",
  "VIE",
  "MUC",
  "BER",
  "CPH",
  "ARN",
  "OSL",
  "HEL",
  "DUB",
  "EDI",
  "BRU",
  "PRG",
  "WAW",
  "BUD",
  "ATH",
  "LJU",
  "ZAG",
  "KEF",
  "DOH",
  "AUH",
  "RUH",
  "AMM",
  "CAI",
  "CMN",
  "JNB",
  "CPT",
  "NBO",
  "ADD",
  "LOS",
  "ACC",
  "DEL",
  "BOM",
  "BLR",
  "BKK",
  "KUL",
  "CGK",
  "DPS",
  "MNL",
  "SGN",
  "HAN",
  "HKG",
  "TPE",
  "ICN",
  "KIX",
  "PVG",
  "PEK",
  "CMB",
  "MLE",
  "KTM",
  "SYD",
  "MEL",
  "BNE",
  "PER",
  "AKL",
  "ORD",
  "SFO",
  "MIA",
  "ATL",
  "BOS",
  "SEA",
  "DFW",
  "DEN",
  "IAD",
  "LAS",
  "PHX",
  "IAH",
  "MSP",
  "DTW",
  "PHL",
  "CLT",
  "MCO",
  "SAN",
  "HNL",
  "YYZ",
  "YVR",
  "YUL",
  "MEX",
  "CUN",
  "BOG",
  "LIM",
  "GRU",
  "GIG",
  "EZE",
  "SCL",
  "PTY",
  "GVA",
  "NCE",
  "MAN",
  "OTP",
  "MCT",
  "HKT",
  "ALA",
  "TAS",
  "SVQ",
  "VCE",
  "HAM",
  "LYS",
  "SPU",
  "BEG",
  "TBS",
  "CHC",
  "SJO",
  "MBJ",
  "AUS",
  "SLC",
  "PDX",
  "BNA",
] as const;
export const HUBS: readonly AirportCode[] = AIRPORT_CODES.slice(0, 10);
export type AirportCode = (typeof AIRPORT_CODES)[number];

export interface Airport {
  code: AirportCode;
  city: string;
  name: string;
  country: string;
  tz: string;
  lat: number;
  lon: number;
}

export type Cabin = "economy" | "business";
export const CABINS = ["economy", "business"] as const;

export const MEALS = ["standard", "vegetarian", "vegan", "halal", "kosher", "gluten_free", "child"] as const;
export type Meal = (typeof MEALS)[number];

export const MAX_PASSENGERS = 4;
export const MAX_BAGS = 3;
export const BOOKING_WINDOW_DAYS = 60;

export interface Flight {
  /** Stable: number and local departure date, e.g. SX204-2026-11-28. */
  flightId: string;
  number: string;
  from: AirportCode;
  to: AirportCode;
  /** Local departure date and time at `from`. */
  date: string;
  depart: string;
  /** Local arrival time at `to`; `arriveDate` may be a day (or two) later. */
  arriveDate: string;
  arrive: string;
  departUtc: string;
  arriveUtc: string;
  durationMin: number;
  aircraft: string;
  /** Per passenger, cents. */
  fares: Record<Cabin, number>;
  seatsLeft: Record<Cabin, number>;
  status: "scheduled" | "cancelled";
  /** A connection: its flights in order (each a nonstop Flight). Absent for a nonstop. */
  legs?: Flight[];
  /** A connection: where and how long the traveler waits between flights. */
  layovers?: { airport: AirportCode; minutes: number }[];
}

export interface SeatCabin {
  cabin: Cabin;
  /** Seat letters with null for an aisle, e.g. ["A","B","C",null,"D","E","F"]. */
  layout: (string | null)[];
  rows: number[];
}

export interface SeatMap {
  flightId: string;
  aircraft: string;
  cabins: SeatCabin[];
  /** Seats nobody can pick: taken by other travelers or this sandbox's bookings. */
  taken: string[];
}

export type SegmentStatus = "confirmed" | "cancelled" | "replaced" | "flown";

export const PAX_TYPES = ["adult", "child", "infant"] as const;
/** Adult 12+, child 2–11 (own seat, child fare), infant under 2 (on an adult's lap, no seat). */
export type PaxType = (typeof PAX_TYPES)[number];

export const GENDERS = ["female", "male", "unspecified"] as const;
/** As on the travel document; "unspecified" is the X marker. */
export type Gender = (typeof GENDERS)[number];
export const DOC_TYPES = ["passport", "national_id"] as const;
export type DocType = (typeof DOC_TYPES)[number];

export interface TravelDocument {
  type: DocType;
  number: string;
  /** Issuing country, as written by the traveler. */
  country: string;
  /** YYYY-MM-DD */
  expiry: string;
}

/** What a traveler gives at booking, besides the name. Nationality and document are required on international trips. */
export interface TravelerDetails {
  gender: Gender;
  /** YYYY-MM-DD */
  birthDate: string;
  nationality: string | null;
  document: TravelDocument | null;
  frequentFlyer: string | null;
}

export interface Contact {
  email: string;
  phone: string;
}

export interface Passenger {
  paxId: string;
  type: PaxType;
  firstName: string;
  lastName: string;
  meal: Meal;
  bags: number;
  /** Null on the demo's seeded bookings. */
  details: TravelerDetails | null;
}

export interface Segment {
  segmentId: string;
  direction: "outbound" | "return";
  flight: Flight;
  cabin: Cabin;
  /** paxId → seat. */
  seats: Record<string, string>;
  status: SegmentStatus;
  /** For a replaced segment: the segment that replaced it. */
  replacedBy: string | null;
  /** For a cancelled segment: why. */
  disruption: string | null;
}

export type BookingStatus = "confirmed" | "disrupted" | "flown";

export interface Booking {
  code: string;
  lastName: string;
  status: BookingStatus;
  passengers: Passenger[];
  segments: Segment[];
  totalPaidCents: number;
  version: number;
  source: "seed" | "booked";
  contact: Contact | null;
  /** Travel insurance bought with the booking. */
  insured: boolean;
}

export type QuoteKind = "booking" | "bags" | "upgrade" | "meal" | "rebook";

export interface Quote {
  quoteId: string;
  kind: QuoteKind;
  /** The booking it changes; null for a new booking. */
  code: string | null;
  title: string;
  /** What will change, one line each, ready to show and say. */
  lines: string[];
  /** Positive: the traveler pays; negative: refund; 0: free. */
  priceDiffCents: number;
  /** For a new booking: the passengers' names and seats per flight, as quoted. */
  preview: {
    /** Every flight booked, connections' legs included, in order. */
    flights: Flight[];
    /** The trip as chosen on screen: a nonstop's or a connection's id each way. */
    trip?: { outbound: string; return: string | null };
    cabin: Cabin;
    passengers: { name: string; type: PaxType; seats: (string | null)[] }[];
  } | null;
  expiresAt: string;
  status: "open" | "confirmed" | "expired";
}

export interface IncomingCall {
  callId: string;
  code: string;
  segmentId: string;
  status: "ringing" | "answered" | "missed" | "done";
  /** Who the airline is calling, e.g. "Nora Reed". */
  to: string;
}

export interface Snapshot {
  revision: number;
  today: string;
  /** Codes and last names of bookings made in this sandbox (for the hint rail only). */
  bookedHere: { code: string; lastName: string }[];
  call: IncomingCall | null;
  /** The assistant's conversation (side panel). */
  conversation: { exists: boolean; sessions: number };
  /** The support agent's conversation (calls and chats). */
  supportConversation: { exists: boolean; sessions: number };
}

export type Tab = "book" | "manage" | "support";
