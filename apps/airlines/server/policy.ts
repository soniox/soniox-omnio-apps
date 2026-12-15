// What Soniox Air's assistant may state as fact, served by the airline_info
// tool instead of living in the instructions: where it flies, the travel rules and
// the policy. Numbers come from the same constants the service enforces, so
// the two can't drift apart. Adding destinations, meals or rules needs no
// change to the instructions.
import { AIRPORT, AIRPORTS, latinScript } from "../fixtures/airports.ts";
import { MAX_CONNECTION_MIN, MIN_CONNECTION_MIN, nonstopFrom } from "./schedule.ts";

const REGION: Record<string, string> = { Europe: "Europe", Asia: "Asia Middle East", Africa: "Africa", America: "America Americas", Australia: "Australia Oceania", Pacific: "Pacific Oceania", Atlantic: "Europe", Indian: "Asia" };
import { BAG_PRICE_CENTS, FREE_BAGS, INSURANCE_CENTS, MIN_LEAD_MS } from "../fixtures/seed.ts";
import { CHILD_FARE_SHARE, INFANT_FEE_CENTS } from "../shared/fares.ts";
import { MEAL_LABEL, money } from "../shared/format.ts";
import { BOOKING_WINDOW_DAYS, HUBS, MAX_BAGS, MAX_PASSENGERS, MEALS } from "../shared/types.ts";

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export const TOPICS = {
  destinations: "Where it flies; query a city, country or region (one airport also lists its nonstop routes)",
  booking_rules: "Booking window, cabins, currency, how many travelers",
  children_and_infants: "Ages, fares and seats for children and infants",
  bags: "Cabin bag and checked bags, by cabin",
  meals: "Meal choices",
  seating: "How seats are assigned and chosen",
  check_in: "Online and airport check-in times",
  changes_and_cancellations: "Changing or cancelling a ticket",
  airline_cancellation: "When Soniox Air cancels a flight",
  delays: "What a traveler gets when a flight is delayed",
  no_show: "Missing a flight",
  special_assistance: "Wheelchairs and other assistance",
  pets: "Pets and service animals",
  extras: "Extra services at booking: checked bags, meals, travel insurance, seats",
  traveler_details: "What each traveler and the booking need at booking time, and what can wait",
  what_can_change_in_this_app: "Which changes to an existing booking the app can make",
} as const;

export type Topic = keyof typeof TOPICS;

export function airlineInfo(topic: Topic, query?: string): unknown {
  switch (topic) {
    case "destinations": {
      if (query && !latinScript(query)) {
        // Matched in English only: a name in another script finding nothing says nothing about the network.
        return { note: `Places are looked up in English: look "${query}" up again by its English name. This says nothing about where Soniox Air flies.` };
      }
      const q = query ? fold(query) : "";
      const hits = AIRPORTS.filter((a) => !q || [a.code, a.city, a.name, a.country, REGION[a.tz.split("/")[0]] ?? ""].some((x) => fold(x).includes(q)));
      const one = hits.length === 1 ? hits[0] : null;

      return {
        network: `${AIRPORTS.length} airports. The hubs (${HUBS.map((h) => AIRPORT[h].city).join(", ")}) fly nonstop to every airport in range; other airports connect to the hubs and to their neighbours. Where there's no nonstop, trips connect through a hub (one or two stops, ${MIN_CONNECTION_MIN} minutes to ${MAX_CONNECTION_MIN / 60} hours between flights), booked as one trip.`,
        destinations: hits.map((a) => `${a.city} ${a.name} (${a.code}), ${a.country}`),
        ...(one ? { nonstop_from_here: nonstopFrom(one.code).map((c) => AIRPORT[c].city) } : {}),
        ...(q && !hits.length
          ? {
              note: `Nothing matches "${query}". If that isn't the English name, look it up again in English. Otherwise Soniox Air doesn't fly there: look up its country or region (Europe, Asia, Africa, America, Australia) to suggest the nearest.`,
            }
          : {}),
      };
    }
    case "booking_rules":
      return {
        window: `From today up to ${BOOKING_WINDOW_DAYS} days ahead; flights leaving within ${MIN_LEAD_MS / 60_000} minutes can't be booked.`,
        cabins: ["Economy", "Business"],
        currency: "US dollars",
        travelers: `Up to ${MAX_PASSENGERS} seats per booking (adults and children); infants on a lap come on top. At least one adult on every booking.`,
        trips: "One way or return, same route both ways.",
      };
    case "children_and_infants":
      return {
        adults: "12 and older.",
        children: `2 to 11: own seat, ${Math.round(CHILD_FARE_SHARE * 100)}% of the adult fare, a kids' meal by default.`,
        infants: `Under 2: on an adult's lap, no seat, ${money(INFANT_FEE_CENTS)} per flight. At most one infant per adult.`,
        unaccompanied: "Children under 12 can't fly alone in this app.",
      };
    case "bags":
      return {
        cabin_bag: "One cabin bag up to 8 kg and one small personal item, all fares.",
        checked: `Economy includes ${FREE_BAGS.economy}, Business includes ${FREE_BAGS.business}. Each extra checked bag is ${money(BAG_PRICE_CENTS)} per flight, up to ${MAX_BAGS} per traveler, 23 kg each. Bags already bought are not refundable: they can be added, not removed.`,
      };
    case "meals":
      return { choices: MEALS.map((m) => MEAL_LABEL[m]), price: "Free; can be changed on an existing booking.", children: "Kids' meal by default." };
    case "extras":
      return {
        checked_bags: `Economy includes ${FREE_BAGS.economy}, Business ${FREE_BAGS.business}; each extra bag is ${money(BAG_PRICE_CENTS)} per flight, up to ${MAX_BAGS} per traveler (23 kg each). Cheaper now than at the airport.`,
        meals: `Free: ${MEALS.map((m) => MEAL_LABEL[m]).join(", ")}.`,
        travel_insurance: `${money(INSURANCE_CENTS)} per traveler for the whole trip: cancellation refund for illness or injury, medical cover abroad up to $250,000, and up to $1,500 for delayed or lost bags.`,
        seats: "Free to choose on the seat map; otherwise travelers sit side by side.",
      };
    case "traveler_details":
      return {
        each_traveler_at_booking: "First and last name as on the travel document, gender as on the document (female, male or unspecified), date of birth.",
        booking: "An email address and a phone number with country code, for travel updates.",
        international_trips: "Also each traveler's nationality and passport or national ID card (number, issuing country, expiry; valid until the last flight), required at booking because the airline sends them to the authorities before departure. Domestic trips (both airports in one country) don't need them.",
        optional: "Frequent flyer number.",
        ages: "Adults are 12 or older and children 2 to 11 on the first flight; infants are under 2 on the last flight.",
      };
    case "seating":
      return {
        assignment: "Seats are free to choose. If none are chosen, the party is seated side by side.",
        positions: "Whether a seat is by the window, in the middle or on the aisle comes from seat_map: only say what it lists.",
        infants: "Infants have no seat of their own.",
      };
    case "check_in":
      return { online: "From 24 hours to 2 hours before departure.", airport: "Desks close 60 minutes before departure, 90 minutes for flights to or from New York and Los Angeles." };
    case "changes_and_cancellations":
      return { app: "Not handled in this app; details on the Soniox Air website.", economy: "Can be changed for a fee or cancelled for travel credit.", business: "Refundable." };
    case "airline_cancellation":
      return {
        rebooking: "Only the cancelled flight is rebooked, free, on another Soniox Air flight on the same route that day or the next; the rest of the ticket stays as it was.",
        refund: "Or a full refund, through the website.",
        care: "Meals and a hotel if the wait is overnight.",
      };
    case "delays":
      return { over_3_hours: "Meal vouchers at the airport.", over_5_hours: "The traveler may cancel for a full refund." };
    case "no_show":
      return { rule: "If the traveler misses a flight or doesn't take it, the rest of the ticket is cancelled, onward and return flights too.", app: "Not handled in this app; point them to the website." };
    case "special_assistance":
      return { rule: "Wheelchairs and assistance are free; request at least 48 hours ahead through the website." };
    case "pets":
      return { cabin: "Small cats and dogs up to 8 kg in the cabin on flights within Europe only, $90 per flight.", service_dogs: "Fly free on all routes." };
    case "what_can_change_in_this_app":
      return {
        possible: [`Checked bags, 0 to ${MAX_BAGS} per traveler`, "Upgrade a flight to Business", "Meal per traveler", "Rebooking a flight Soniox Air cancelled"],
        not_possible: "Dates, names, seats on an existing booking, cancellations: the Soniox Air website.",
      };
  }
}
