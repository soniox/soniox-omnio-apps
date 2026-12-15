import { z } from "zod";
import { action, bookingCode, flightId, lastName, md, quoteSay } from "./kit.ts";

export default action({
  name: "quote_rebooking",
  description: md`
    Quote moving a cancelled flight on a booking to one of the rebooking options
    (free). Seats are assigned side by side.
  `,
  input: z.strictObject({ booking_code: bookingCode, last_name: lastName, segment_id: z.string().max(4), flight_id: flightId }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);
    const q = s.quoteRebooking(sandbox, b.code, i.segment_id, i.flight_id);

    return { say: quoteSay(q), show: q };
  },
});
