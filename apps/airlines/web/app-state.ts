// What the agents see of the page, as the app's state (`useConversationAppState` in
// web/index.tsx). Each name says how one thing is now; the agent reads the
// latest of each at its next turn, and a change never makes it speak. Events
// are only for what the traveler did that may need an answer (a pick, a
// submit, a confirm by tap).
//
// The server owns one more name, `session` (how this conversation started:
// the channel, a call about a cancelled flight), sent as initial_state
// (server/index.ts).
import type { ConversationAppStateContent as StateContent } from "@soniox/client";
import { bookingSay } from "../shared/booking-say.ts";
import { partyLabel } from "../shared/fares.ts";
import { city, clock12, MEAL_LABEL, money, shortDate } from "../shared/format.ts";
import type { Flight } from "../shared/types.ts";
import { FIELD_ORDER, fieldRuleFor, findFlight, formErrors, international, missingDetails, type Progress, type Screen } from "./screen.ts";

export type Channel = "assistant" | "support";

/** The Book tab's step, as the agent reads it. */
export function bookStep(s: Screen): string {
  if (s.booked) {
    return "booked: the confirmation with the booking code";
  }
  if (s.quote?.kind === "booking") {
    return "review: the price and Book now";
  }
  if (s.bookView === "extras") {
    return "seats and extras (seat map, meals, checked bags, travel insurance)";
  }
  if (s.bookView === "trip") {
    return "travelers form";
  }
  if (!s.search) {
    return "search form";
  }
  if (!s.search.return) {
    return "flight results";
  }

  return s.leg === "return" ? "flight results: outbound picked, the RETURN options showing" : "flight results: the OUTBOUND options showing";
}

/** The form's open section: a traveler, or the contact. */
export function openSection(s: Screen): string {
  return s.formTab >= s.names.length ? "Contact (email, phone)" : `Traveler ${s.formTab + 1}${s.names[s.formTab]?.firstName ? ` (${s.names[s.formTab].firstName})` : ""}`;
}

/** `screen`: the tab and what it shows. */
function screenState(s: Screen, channel: Channel): string {
  const done = s.done ? ` Just done: ${s.done}` : "";
  if (channel === "support" || s.tab === "support") {
    const open = s.booking ? `booking ${s.booking.code} open` : "no booking open";
    const where = channel === "support" ? "The Support screen" : "The Support tab";

    return `${where}: ${open}${s.rebooking ? ", with replacement flights to pick from" : ""}${s.quote && s.quote.kind !== "booking" ? ", with a quote to confirm" : ""}.${done}`;
  }
  if (s.tab === "manage") {
    return `The Manage tab: ${s.booking ? `booking ${s.booking.code} open` : "the lookup form (booking code and last name), no booking open"}${s.quote && s.quote.kind !== "booking" ? ", with a quote to confirm" : ""}.${done}`;
  }
  const section = s.bookView === "trip" && !s.booked && s.quote?.kind !== "booking" ? `, ${openSection(s)} section open` : "";

  return `The Book tab, step: ${bookStep(s)}${section}.${done}`;
}

/** One option in a list, as the traveler sees it. */
function optionLine(f: Flight, n: number, cabin: "economy" | "business", seated: number): string {
  const stops = f.legs ? `${f.layovers!.length} stop${f.layovers!.length > 1 ? "s" : ""}` : "nonstop";
  const price = f.status === "cancelled" ? "CANCELLED" : f.seatsLeft[cabin] < seated ? "sold out" : `${money(f.fares[cabin])} per traveler`;

  return `${n}. ${f.flightId}: ${clock12(f.depart)} to ${clock12(f.arrive)}${f.arriveDate !== f.date ? " next day" : ""}, ${stops}, ${price}`;
}

/** `search`: the search and its numbered results, on the Book tab. */
function searchState(s: Screen): StateContent {
  const r = s.search;
  if (!r) {
    return null;
  }

  return {
    options_visible: s.tab === "book" && s.bookView === "results" && !s.booked,
    booking_status: s.booked ? "confirmed" : "draft, not booked; show_booking_step to see alternatives",
    route: `${city(r.from)} to ${city(r.to)}`,
    date: shortDate(r.date),
    return_date: r.returnDate ? shortDate(r.returnDate) : "one way",
    travelers: r.party,
    cabin: r.cabin,
    outbound_options: r.outbound.map((f, i) => optionLine(f, i + 1, r.cabin, r.passengers)),
    ...(r.return ? { return_options: r.return.map((f, i) => optionLine(f, i + 1, r.cabin, r.passengers)) } : {}),
    ...(s.days ? { prices_by_day: s.days.days.map((d) => `${shortDate(d.date)}: ${d.cheapestCents == null ? "no flights" : `from ${money(d.cheapestCents)}`}`) } : {}),
  };
}

/** `search_form`: the search bar as the traveler set it, not searched yet (Find not pressed). */
function searchFormState(s: Screen): StateContent {
  const f = s.searchForm;
  if (!f || s.tab !== "book" || s.booked) {
    return null;
  }
  const dates = f.roundTrip ? `${shortDate(f.date)}, back ${f.returnDate ? shortDate(f.returnDate) : "(no date yet)"}` : `${shortDate(f.date)}, one way`;

  return `From ${city(f.from)} (${f.from}) to ${city(f.to)} (${f.to}), ${dates}, ${partyLabel(f.party)}, ${f.cabin}. Set by the traveler, not searched yet.`;
}

/** `selected_flights`: the flights picked, and the seats. */
export function selectedState(s: Screen): StateContent {
  const line = (id: string | null) => {
    const f = findFlight(s, id);

    return f ? `${f.flightId}: ${city(f.from)} to ${city(f.to)}, ${shortDate(f.date)} at ${clock12(f.depart)}` : null;
  };
  const outbound = line(s.selection.outbound);
  const back = line(s.selection.return);
  if (!outbound && !back) {
    return null;
  }

  return {
    outbound,
    ...(s.search?.return ? { return: back } : {}),
    seats_picked: Object.keys(s.seats).length ? s.seats : "none yet",
  };
}

/**
 * `seat_map`: the seat map open on screen, with every free seat in its cabin by row
 * ("10: A B E F"), so "is 10E free?" is read here, not guessed from a tool's short list.
 */
function seatMapState(s: Screen): StateContent {
  const m = s.seatMap;
  if (!m || s.bookView !== "extras" || s.booked) {
    return null;
  }
  const taken = new Set(m.map.taken);
  const cabin = m.map.cabins.find((c) => c.cabin === m.cabin);
  if (!cabin) {
    return null;
  }
  const letters = cabin.layout.filter((l): l is string => Boolean(l));
  const rows = cabin.rows.map((r) => `${r}: ${letters.filter((l) => !taken.has(`${r}${l}`)).join(" ") || "full"}`);

  return { flight_id: m.map.flightId, cabin: m.cabin, free_seats_by_row: rows, picked: s.seats[m.map.flightId] ?? [] };
}

/** `traveler_form`: the form as a whole: which section is open, whether it's complete, who wrote it last, the contact. */
function formState(s: Screen): StateContent {
  if (!s.names.length || !s.selection.outbound) {
    return null;
  }
  const e = formErrors(s, s.today);
  const missing = missingDetails(s, s.today);

  return {
    open_section: s.tab === "book" && s.bookView === "trip" && !s.booked ? openSection(s) : null,
    nationality: international(s) ? "required for each traveler" : "optional on this domestic trip",
    complete: missing.length === 0,
    ...(missing.length ? { still_needed: missing } : {}),
    last_written_by: s.namesBy?.who ?? "nobody yet",
    contact: {
      email: s.contact.email || null,
      phone: s.contact.phone || null,
      ...(Object.keys(e.contact).length ? { to_do: e.contact } : {}),
    },
  };
}

const SNAKE: Record<(typeof FIELD_ORDER)[number], string> = {
  firstName: "first_name",
  lastName: "last_name",
  gender: "gender",
  birthDate: "date_of_birth",
  nationality: "nationality",
  docType: "document_type",
  docNumber: "document_number",
  docCountry: "document_country",
  docExpiry: "document_expiry",
  frequentFlyer: "frequent_flyer",
};

/** `traveler_<n>`: one traveler on the form: what's filled, and what's missing or wrong with the rule for it. One name each keeps every content small. */
function travelerState(s: Screen, i: number): StateContent {
  const t = s.names[i];
  if (!t || !s.selection.outbound) {
    return null;
  }
  const errs = formErrors(s, s.today).travelers[i];
  const todo = FIELD_ORDER.filter((f) => errs[f]);

  return {
    traveler: i + 1,
    type: t.type,
    filled: Object.fromEntries(FIELD_ORDER.filter((f) => t[f] && !errs[f]).map((f) => [SNAKE[f], t[f]])),
    ...(todo.length ? { to_do: Object.fromEntries(todo.map((f) => [SNAKE[f], errs[f] === "Required" ? `missing; ${fieldRuleFor(s, f, t.type)}` : `invalid: ${errs[f]}`])) } : { complete: true }),
  };
}

/** `extras`: meals and bags per traveler, and insurance, once the extras step has been shown. */
export function extrasState(s: Screen): StateContent {
  if (!s.extrasShown || !s.names.length || s.booked) {
    return null;
  }

  return {
    per_traveler: s.names.map((n, i) => `${i + 1} ${n.firstName || `Traveler ${i + 1}`}: ${MEAL_LABEL[s.extras.meals[i] ?? "standard"]} meal, ${s.extras.bags[i] ?? 0} checked bag(s) total`),
    travel_insurance: s.extras.insurance,
  };
}

/** `quote`: the price on screen, waiting for a yes. */
function quoteState(s: Screen, channel: Channel): StateContent {
  const q = s.quote;
  if (!q || (channel === "support" && q.kind === "booking")) {
    return null;
  }

  return { quote_id: q.quoteId, what: q.title, lines: q.lines, price: q.priceDiffCents > 0 ? `${money(q.priceDiffCents)} to pay` : q.priceDiffCents < 0 ? `${money(-q.priceDiffCents)} refund` : "free", status: q.status };
}

/** `booking`: the existing booking open on Manage or Support, with the ids the change tools take. */
function bookingState(s: Screen): StateContent {
  return s.booking ? { ...bookingSay(s.booking), last_name: s.booking.lastName } : null;
}

/** `rebooking_options`: replacement flights for a cancelled one, numbered. */
function rebookingState(s: Screen): StateContent {
  if (!s.rebooking) {
    return null;
  }

  return {
    for_segment: s.rebooking.segmentId,
    options: s.rebooking.options.map((f, i) => `${i + 1}. ${f.flightId}: ${city(f.from)} to ${city(f.to)}, ${shortDate(f.date)} at ${clock12(f.depart)}`),
  };
}

/** `just_booked`: the trip booked on the Book tab. */
function bookedState(s: Screen): StateContent {
  return s.booked ? `Booking ${s.booked.code} is confirmed and on screen.` : null;
}

/** `loading`: a search or booking in progress, as the progress bar shows it. */
export function loadingState(p: Progress | null, now: number): StateContent {
  if (!p) {
    return null;
  }
  const left = Math.max(0, p.ms - (now - p.start));

  return `${p.label}: ${Math.min(99, Math.round(((now - p.start) / p.ms) * 100))}% done, about ${Math.max(1, Math.round(left / 1000))} s left.`;
}

/** Most travelers a form can have (MAX_PASSENGERS seated plus as many infants). */
export const MAX_FORM_TRAVELERS = 8;

/**
 * `pointing_at` (web/pointing.tsx): what the mouse is on, so "this one" said while pointing resolves.
 * Every name the page owns, for one agent. The support agent sees only the
 * Support screen, so it gets no Book names (they stay cleared).
 */
export function appState(s: Screen, channel: Channel, pointing: string | null = null): Record<string, StateContent> {
  const book = channel === "assistant";
  const travelers = Object.fromEntries(Array.from({ length: MAX_FORM_TRAVELERS }, (_, i) => [`traveler_${i + 1}`, book ? travelerState(s, i) : null]));

  return {
    screen: screenState(s, channel),
    search: book ? searchState(s) : null,
    search_form: book ? searchFormState(s) : null,
    selected_flights: book ? selectedState(s) : null,
    seat_map: book ? seatMapState(s) : null,
    traveler_form: book ? formState(s) : null,
    ...travelers,
    extras: book ? extrasState(s) : null,
    quote: quoteState(s, channel),
    just_booked: book ? bookedState(s) : null,
    booking: bookingState(s),
    rebooking_options: rebookingState(s),
    pointing_at: pointing && (book || pointing.startsWith("replacement")) ? `The traveler's mouse is on ${pointing}.` : null,
  };
}
