import { z } from "zod";
import { flightLine, say12 } from "../../shared/format.ts";
import { action, bookingCode, flightSay, lastName, md } from "./kit.ts";

export default action({
  name: "rebooking_options",
  description: md`
    For a cancelled flight on a booking: replacement flights on the same route, that
    day and the next, with room for every traveler. Shows them on the Support tab.
  `,
  input: z.strictObject({ booking_code: bookingCode, last_name: lastName, segment_id: z.string().max(4) }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);
    const r = s.rebookingOptions(sandbox, b.code, i.segment_id);
    const party = {
      adults: b.passengers.filter((p) => p.type === "adult").length,
      children: b.passengers.filter((p) => p.type === "child").length,
      infants: b.passengers.filter((p) => p.type === "infant").length,
    };

    return {
      say: {
        shown_on_screen: true,
        cancelled: say12(flightLine(r.segment.flight)),
        options: r.options.map((f, n) => {
          const { price_per_traveler: _p, total_for_all_travelers: _t, ...rest } = flightSay(f, r.segment.cabin, party, n + 1) as Record<string, unknown>;

          return { ...rest, price: "free (rebooking)" };
        }),
        ...(r.options.length ? {} : { note: "No replacement flights with enough seats. Offer a full refund per the policy." }),
      },
      show: { booking: r.booking, segmentId: r.segment.segmentId, options: r.options },
    };
  },
});
