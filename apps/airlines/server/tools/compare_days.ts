import { z } from "zod";
import { clock12, longDate, money } from "../../shared/format.ts";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { action, airport, cabin, date, md, routeOf } from "./kit.ts";

export default action({
  name: "compare_days",
  description: md`
    Compare prices across several days (up to a week) for one route: the cheapest
    fare for the whole party on each day, shown on screen as a row of days. Use for
    'the cheapest day this week' or 'is Thursday cheaper?'. Then search_flights the
    day they pick.
  `,
  input: z.strictObject({
    from: airport,
    to: airport,
    start_date: date.describe("First day, YYYY-MM-DD"),
    end_date: date.describe("Last day, YYYY-MM-DD, at most 6 days after the first"),
    adults: z.number().int().min(1).max(MAX_PASSENGERS),
    children: z.number().int().min(0).max(MAX_PASSENGERS - 1).optional(),
    infants: z.number().int().min(0).max(MAX_PASSENGERS).optional(),
    cabin,
  }),
  run: (s, sandbox, i) => {
    const party = { adults: i.adults, children: i.children ?? 0, infants: i.infants ?? 0 };
    const r = s.compareDays(sandbox, { ...routeOf(i.from, i.to), startDate: i.start_date, endDate: i.end_date, party, cabin: i.cabin });
    const priced = r.days.filter((d) => d.cheapestCents !== null);
    const best = priced.reduce<(typeof priced)[number] | null>((a, d) => (!a || d.cheapestCents! < a.cheapestCents! ? d : a), null);

    return {
      say: {
        shown_on_screen: true,
        days: r.days.map((d) => ({ date: longDate(d.date), cheapest_for_all_travelers: d.cheapestCents === null ? "no seats" : money(d.cheapestCents), departs: d.cheapestDepart ? clock12(d.cheapestDepart) : null })),
        cheapest_day: best ? `${longDate(best.date)}, ${money(best.cheapestCents!)}` : "none",
      },
      show: r,
    };
  },
});
