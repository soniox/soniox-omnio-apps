import { z } from "zod";
import { type Party, partyFare, seatedCount } from "../../shared/fares.ts";
import { money } from "../../shared/format.ts";
import { type Flight, MAX_PASSENGERS } from "../../shared/types.ts";
import { checkParty } from "../service.ts";
import { action, airport, cabin, date, flightSay, md, routeOf } from "./kit.ts";

/** The cheapest bookable pair, totalled here so the agent never adds prices up itself. */
function cheapest(out: Flight[], back: Flight[], c: "economy" | "business", party: Party) {
  const ok = (f: Flight) => f.status === "scheduled" && f.seatsLeft[c] >= seatedCount(party);
  const pairs = out.filter(ok).flatMap((o) => back.filter(ok).filter((b) => Date.parse(b.departUtc) - Date.parse(o.arriveUtc) >= 2 * 3600_000).map((b) => ({ o, b })));
  if (!pairs.length) {
    return null;
  }
  const best = pairs.reduce((x, y) => (y.o.fares[c] + y.b.fares[c] < x.o.fares[c] + x.b.fares[c] ? y : x));

  return {
    outbound_option: out.indexOf(best.o) + 1,
    return_option: back.indexOf(best.b) + 1,
    total_for_all_travelers: money(partyFare(best.o, c, party) + partyFare(best.b, c, party)),
  };
}

export default action({
  name: "search_flights",
  description: md`
    Search Soniox Air flights and show them on the Book tab as numbered options.
    Call it as soon as you hear where from and to, before asking anything else:
    without a date it only checks the route. Where there's no nonstop, it offers
    connections via a hub (one trip, one booking). For a round trip pass
    return_date; the return options are listed separately. Count travelers as
    adults, children and infants (ages in airline_info children_and_infants).
    Rules about travelers, dates and places are checked here: if it refuses, its
    error says why. Re-run it whenever the traveler changes the route, dates,
    travelers or cabin.
  `,
  input: z.strictObject({
    from: airport,
    to: airport,
    date: date.optional().describe("Departure date, YYYY-MM-DD; leave out to only check the route"),
    return_date: date.optional().describe("Return date for a round trip; omit for one way"),
    adults: z.number().int().min(1).max(MAX_PASSENGERS).describe("Travelers 12 and older. At least 1."),
    children: z.number().int().min(0).max(MAX_PASSENGERS - 1).optional().describe("Children 2 to 11: own seat, child fare"),
    infants: z.number().int().min(0).max(MAX_PASSENGERS).optional().describe("Infants under 2, on an adult's lap: no seat, small fee. At most one per adult"),
    cabin: cabin.describe("economy unless the traveler asked for business"),
  }),
  run: (s, sandbox, i) => {
    const party = { adults: i.adults, children: i.children ?? 0, infants: i.infants ?? 0 };
    const route = routeOf(i.from, i.to);
    if (!i.date) {
      checkParty(party);

      return {
        say: {
          route_ok: true,
          ask_now: "When would you like to fly, and is it one way or a return?",
          next: "Ask that (in your own words), unless they already gave the dates or said one way. Don't mention this check or that Soniox Air flies the route.",
        },
        // The search bar shows the route, ready for the dates.
        show: { ...route, party, cabin: i.cabin, routeOnly: true as const },
      };
    }
    const r = s.search(sandbox, { ...route, date: i.date, returnDate: i.return_date, party, cabin: i.cabin });

    return {
      say: {
        shown_on_screen: true,
        outbound: r.outbound.map((f, n) => flightSay(f, r.cabin, r.party, n + 1)),
        ...(r.return ? { return: r.return.map((f, n) => flightSay(f, r.cabin, r.party, n + 1)) } : {}),
        ...(r.return ? { cheapest_round_trip: cheapest(r.outbound, r.return, r.cabin, r.party) } : {}),
        ...(r.outbound.length ? {} : { note: "No more flights that day: they've left or leave within the hour. Offer the next day." }),
      },
      show: r,
    };
  },
});
