import { z } from "zod";
import { MAX_BAGS } from "../../shared/types.ts";
import { action, bookingCode, lastName, md, quoteSay } from "./kit.ts";

export default action({
  name: "quote_bags",
  description: md`
    Quote adding checked bags for one traveler on all upcoming flights of a booking
    (up to ${MAX_BAGS} in total; bought bags aren't refundable, so the number can
    only go up). Shows the price on screen.
  `,
  input: z.strictObject({
    booking_code: bookingCode,
    last_name: lastName,
    passenger_id: z.string().max(4).describe("P1, P2… from find_booking"),
    bags: z.number().int().min(0).max(MAX_BAGS).describe("The new total number of checked bags for this traveler"),
  }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);
    const q = s.quoteBags(sandbox, b.code, i.passenger_id, i.bags);

    return { say: quoteSay(q), show: q };
  },
});
