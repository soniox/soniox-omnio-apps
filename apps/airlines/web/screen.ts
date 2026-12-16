// What the traveler sees: one object for the whole page, changed the same way
// by the assistant's tools and by the traveler's own taps. The agents see it
// as the app's state (web/app-state.ts).
import { AIRPORT } from "../fixtures/airports.ts";
import { contactErrors, type FieldKey, fieldRule, travelerErrors, type TripContext } from "../shared/traveler-rules.ts";
import { type Party, partyTypes } from "../shared/fares.ts";
import type { AirportCode, Booking, Cabin, DocType, Flight, Gender, Meal, PaxType, Quote, SeatMap, Tab } from "../shared/types.ts";
import type { ActionName, SearchShow, ShowByAction } from "./api.ts";

/** One traveler on the form, as typed or filled by the assistant. Dates are YYYY-MM-DD; "" is not given yet. */
export interface Traveler {
  firstName: string;
  lastName: string;
  type: PaxType;
  gender: Gender | "";
  birthDate: string;
  nationality: string;
  docType: DocType | "";
  docNumber: string;
  docCountry: string;
  docExpiry: string;
  frequentFlyer: string;
}

export const BLANK_TRAVELER: Omit<Traveler, "type"> = {
  firstName: "",
  lastName: "",
  gender: "",
  birthDate: "",
  nationality: "",
  docType: "",
  docNumber: "",
  docCountry: "",
  docExpiry: "",
  frequentFlyer: "",
};

/** The Book tab's search bar. Dates are YYYY-MM-DD; returnDate is "" one way. */
export interface SearchForm {
  from: AirportCode;
  to: AirportCode;
  roundTrip: boolean;
  date: string;
  returnDate: string;
  party: Party;
  cabin: Cabin;
}

/** The search bar's part of an assistant's lookup: the dates only on a search with one. */
export type Asked = Pick<SearchForm, "from" | "to" | "party" | "cabin"> & { date?: string; returnDate?: string | null };

/** The search bar after the assistant's lookup: what it looked up, the rest as it was. */
export function followAsked(form: SearchForm, asked: Asked): SearchForm {
  const { from, to, party, cabin, date, returnDate } = asked;

  return { ...form, from, to, party, cabin, ...(date ? { date, roundTrip: Boolean(returnDate), returnDate: returnDate ?? "" } : {}) };
}

/** A search or booking in progress: the progress bar, and what the agents read of it. */
export type Progress = { label: string; start: number; ms: number };

export interface Screen {
  tab: Tab;
  /** The Book tab's step before review: picking flights, or the trip (seats and names). */
  bookView: "results" | "trip" | "extras";
  /** The extras step: per traveler (same order as names) checked bags and meal, and insurance for all. */
  extras: { bags: number[]; meals: Meal[]; insurance: boolean };
  /** Whether the extras step has been on screen since the flights were chosen (the assistant offers them before quoting). */
  extrasShown: boolean;
  search: SearchShow | null;
  /** The search bar as the traveler changed it, until it's searched (null: untouched, or what's searched). */
  searchForm: SearchForm | null;
  /** Prices day by day for a route (compare_days), shown above the results. */
  days: ShowByAction["compare_days"] | null;
  /** What the assistant last looked up (a route, the days, a search): the search bar follows it (`followAsked`). */
  asked: Asked | null;
  selection: { outbound: string | null; return: string | null };
  /** Which list the flight results show. */
  leg: "outbound" | "return";
  seatMap: { map: SeatMap; cabin: "economy" | "business"; suggestions: string[][] } | null;
  /** Seats picked per flight id, before the review. */
  seats: Record<string, string[]>;
  names: Traveler[];
  /** The booking's contact on the traveler form. */
  contact: { email: string; phone: string; phoneCountry: string };
  /** The sandbox's today (YYYY-MM-DD), for the form's date rules. */
  today: string;
  /** The form's open section: a traveler's index, or names.length for the contact. */
  formTab: number;
  /** Who last wrote the names, and when: the assistant can't quote names the traveler hasn't had a moment to see. */
  namesBy: { who: "assistant" | "traveler"; at: number } | null;
  /** The current quote, on whichever tab it belongs to. */
  quote: Quote | null;
  /** The booking just made on the Book tab. */
  booked: Booking | null;
  /** The booking open on Manage (and Support). */
  booking: Booking | null;
  rebooking: { segmentId: string; options: Flight[] } | null;
  /** A short "done" line after a change was confirmed. */
  done: string | null;
}

export const EMPTY: Screen = {
  tab: "book",
  bookView: "results",
  search: null,
  searchForm: null,
  days: null,
  asked: null,
  selection: { outbound: null, return: null },
  leg: "outbound",
  seatMap: null,
  seats: {},
  names: [],
  extras: { bags: [], meals: [], insurance: false },
  extrasShown: false,
  contact: { email: "", phone: "", phoneCountry: "" },
  today: new Date().toISOString().slice(0, 10),
  formTab: 0,
  namesBy: null,
  quote: null,
  booked: null,
  booking: null,
  rebooking: null,
  done: null,
};

export const tabOfQuote = (q: Quote): Tab => (q.kind === "booking" ? "book" : q.kind === "rebook" ? "support" : "manage");

const has = (x: string) => x.trim().length > 0;

/** A trip across a border: nationality and a document are needed at booking (the server checks the same). */
export const international = (s: Pick<Screen, "search">) => Boolean(s.search && AIRPORT[s.search.from]?.country !== AIRPORT[s.search.to]?.country);

/** The trip as the form's rules need it. */
export function tripContext(s: Pick<Screen, "search">, today: string): TripContext {
  return {
    today,
    first: s.search?.date ?? today,
    last: s.search?.returnDate ?? s.search?.date ?? today,
    international: international(s),
  };
}

const FIELD_WORDS: Record<FieldKey, string> = {
  firstName: "first name",
  lastName: "last name",
  gender: "gender",
  birthDate: "date of birth",
  nationality: "nationality",
  docType: "document type",
  docNumber: "document number",
  docCountry: "issuing country",
  docExpiry: "document expiry",
  frequentFlyer: "frequent flyer number",
};
export const FIELD_ORDER = Object.keys(FIELD_WORDS) as FieldKey[];

/** Each traveler's field errors (missing or invalid), by the shared rules. */
export function formErrors(s: Pick<Screen, "names" | "contact" | "search">, today: string) {
  const ctx = tripContext(s, today);

  return {
    travelers: s.names.map((t, i) => travelerErrors(t.firstName.trim() || `Traveler ${i + 1}`, t, ctx)),
    contact: contactErrors(s.contact, s.contact.phoneCountry),
  };
}

/** The first form section with something to fix (a traveler's index, or names.length for the contact), else the current one. */
export function nextSection(s: Pick<Screen, "names" | "contact" | "search" | "formTab">, today: string): number {
  const e = formErrors(s, today);
  const i = e.travelers.findIndex((x) => Object.keys(x).length > 0);
  if (i >= 0) {
    return i;
  }

  return Object.keys(e.contact).length ? s.names.length : s.formTab;
}

/** The rule for a field, for this trip: what the agent is told about a field still to fill. */
export function fieldRuleFor(s: Pick<Screen, "search" | "today">, f: FieldKey, type: PaxType): string {
  return fieldRule(f, type, tripContext(s, s.today));
}

/** What the form still needs or has wrong, one line per traveler, in the order of the fields. */
export function missingDetails(s: Pick<Screen, "names" | "contact" | "search">, today: string): string[] {
  const e = formErrors(s, today);
  const out: string[] = [];
  e.travelers.forEach((errs, i) => {
    const who = has(s.names[i].firstName) ? s.names[i].firstName.trim() : `Traveler ${i + 1}`;
    const items = FIELD_ORDER.filter((f) => errs[f]).map((f) => (errs[f] === "Required" ? FIELD_WORDS[f] : `${FIELD_WORDS[f]} (${errs[f]})`));
    if (items.length) {
      out.push(`${who}: ${items.join(", ")}`);
    }
  });
  const c = (["email", "phone"] as const).filter((f) => e.contact[f]).map((f) => (e.contact[f] === "Required" ? f : `${f} (${e.contact[f]})`));
  if (c.length) {
    out.push(`Contact: ${c.join(", ")}`);
  }

  return out;
}

/** Match by position within each type: a new adult goes before existing children. */
function resizeParty(s: Screen, party: Party, keepExtras: boolean) {
  const used = new Set<number>();
  const extras: Screen["extras"] = { bags: [], meals: [], insurance: keepExtras && s.extras.insurance };
  const names = partyTypes(party).map((type) => {
    const i = s.names.findIndex((n, j) => n.type === type && !used.has(j));
    if (i >= 0) used.add(i);
    extras.bags.push(keepExtras ? s.extras.bags[i] ?? 0 : 0);
    extras.meals.push((keepExtras ? s.extras.meals[i] : undefined) ?? (type === "child" ? "child" : "standard"));
    return s.names[i] ?? { ...BLANK_TRAVELER, type };
  });

  return { names, extras };
}

export function available(r: SearchShow, leg: Screen["leg"], id: string | null) {
  return r[leg]?.some((f) => f.flightId === id && f.status === "scheduled" && f.seatsLeft[r.cabin] >= r.passengers) ?? false;
}

/** Review exactly the draft on screen, whether requested by tap or voice. */
export function bookingArgs(s: Screen) {
  const { search, selection } = s;
  if (s.booked || !search || !selection.outbound || (search.return && !selection.return)) return null;
  const seats = [selection.outbound, selection.return]
    .filter((id): id is string => !!id && s.seats[id]?.length === search.passengers)
    .map((id) => ({ flight_id: id, seats: s.seats[id] }));
  const v = (x: string) => (has(x) ? x.trim() : null);

  return {
    outbound_flight_id: selection.outbound,
    ...(selection.return ? { return_flight_id: selection.return } : {}),
    cabin: search.cabin,
    ...(seats.length ? { seats } : {}),
    passengers: s.names.map((t, i) => ({
      first_name: t.firstName.trim(),
      last_name: t.lastName.trim(),
      type: t.type,
      gender: t.gender || null,
      date_of_birth: v(t.birthDate),
      nationality: v(t.nationality),
      document: [t.docType, t.docNumber, t.docCountry, t.docExpiry].some(has) ? { type: t.docType || null, number: v(t.docNumber), country: v(t.docCountry), expiry: v(t.docExpiry) } : null,
      frequent_flyer: v(t.frequentFlyer),
      bags: s.extras.bags[i] ?? 0,
      meal: s.extras.meals[i] ?? (t.type === "child" ? "child" : "standard"),
    })),
    contact: { email: v(s.contact.email), phone: v(s.contact.phone) },
    insurance: s.extras.insurance,
  };
}

/** The assistant worked on a flight without picking it first: it counts as picked, in the leg it belongs to. */
function selectFlight(s: Screen, flightId: string): Screen["selection"] {
  if (s.search?.outbound.some((f) => f.flightId === flightId)) {
    return { ...s.selection, outbound: flightId };
  }
  if (s.search?.return?.some((f) => f.flightId === flightId)) {
    return { ...s.selection, return: flightId };
  }

  return s.selection;
}

/** The screen after an action's result arrives, for the assistant's call and the traveler's tap alike. */
export function applyAction<N extends ActionName>(s: Screen, name: N, show: ShowByAction[N]): Screen {
  // Nothing to show (a route check without a date, a policy answer): the screen stays as it is.
  if (show == null) {
    return s;
  }
  switch (name) {
    case "search_flights": {
      if ("routeOnly" in show) {
        const { from, to, party, cabin } = show;

        return { ...s, searchForm: null, asked: { from, to, party, cabin } };
      }
      const r = show as SearchShow;
      const prev = s.search;
      const sameTrip = !s.booked && prev?.from === r.from && prev.to === r.to && prev.date === r.date && prev.returnDate === r.returnDate && prev.cabin === r.cabin;
      const resized = sameTrip && (prev.party.adults !== r.party.adults || prev.party.children !== r.party.children || prev.party.infants !== r.party.infants);
      const selection = {
        outbound: sameTrip && available(r, "outbound", s.selection.outbound) ? s.selection.outbound : null,
        return: sameTrip && available(r, "return", s.selection.return) ? s.selection.return : null,
      };
      const resumeForm = resized && selection.outbound && (!r.return || selection.return);
      const party = resizeParty(s, r.party, sameTrip);

      return {
        ...s,
        asked: { from: r.from, to: r.to, party: r.party, cabin: r.cabin, date: r.date, returnDate: r.returnDate },
        tab: "book",
        bookView: resumeForm ? "trip" : "results",
        searchForm: null,
        search: r,
        days: !resized && s.days && s.days.from === r.from && s.days.to === r.to ? s.days : null,
        selection,
        leg: selection.outbound && r.return && !selection.return ? "return" : "outbound",
        formTab: nextSection({ names: party.names, search: r, contact: s.contact, formTab: 0 }, s.today),
        seatMap: null,
        seats: {},
        ...party,
        extrasShown: sameTrip && s.extrasShown,
        quote: s.quote?.kind === "booking" ? null : s.quote,
        booked: null,
        done: null,
      };
    }
    case "compare_days":
    {
      const d = show as ShowByAction["compare_days"];

      return { ...s, tab: "book", days: d, searchForm: null, asked: { from: d.from, to: d.to, party: d.party, cabin: d.cabin } };
    }
    case "seat_map": {
      const m = show as NonNullable<Screen["seatMap"]>;

      return { ...s, tab: "book", bookView: "extras", extrasShown: true, seatMap: m, selection: selectFlight(s, m.map.flightId) };
    }
    case "choose_seats": {
      const c = show as ShowByAction["choose_seats"];

      return { ...s, tab: "book", bookView: "extras", extrasShown: true, seats: { ...s.seats, [c.flightId]: c.seats }, selection: selectFlight(s, c.flightId) };
    }
    case "quote_booking": {
      const q = show as Quote;
      const seats = { ...s.seats };
      q.preview?.flights.forEach((f, i) => (seats[f.flightId] = q.preview!.passengers.map((p) => p.seats[i]).filter((x): x is string => Boolean(x))));
      // The form is the source of the names; only an empty form (an old quote) takes them from the quote.
      const names = s.names.some((n) => n.firstName)
        ? null
        : q.preview?.passengers.map((p) => {
            const [firstName, ...rest] = p.name.split(" ");

            return { ...BLANK_TRAVELER, firstName, lastName: rest.join(" "), type: p.type };
          });

      const selection = q.preview?.trip ? { outbound: q.preview.trip.outbound, return: q.preview.trip.return } : s.selection;

      return { ...s, tab: "book", bookView: "extras", extrasShown: true, quote: q, seats, names: names ?? s.names, selection, booked: null, done: null };
    }
    case "find_booking": {
      const b = show as Booking;

      return { ...s, tab: "manage", booking: b, quote: null, rebooking: s.rebooking && s.booking?.code === b.code ? s.rebooking : null, done: null };
    }
    case "quote_bags":
    case "quote_upgrade":
    case "quote_meal":
      return { ...s, tab: "manage", quote: show as Quote, done: null };
    case "rebooking_options": {
      const r = show as ShowByAction["rebooking_options"];

      return { ...s, tab: "support", booking: r.booking, rebooking: { segmentId: r.segmentId, options: r.options }, quote: null, done: null };
    }
    case "quote_rebooking":
      return { ...s, tab: "support", quote: show as Quote, done: null };
    case "confirm": {
      const r = show as ShowByAction["confirm"];
      if (r.kind === "booking") {
        return { ...s, tab: "book", quote: null, booked: r.booking, done: r.message };
      }

      return {
        ...s,
        quote: null,
        booking: r.booking,
        rebooking: r.kind === "rebook" ? null : s.rebooking,
        done: r.message,
      };
    }
  }

  return s;
}

export function findFlight(s: Screen, flightId: string | null): Flight | null {
  if (!flightId || !s.search) {
    return null;
  }

  return [...s.search.outbound, ...(s.search.return ?? [])].find((f) => f.flightId === flightId) ?? null;
}
