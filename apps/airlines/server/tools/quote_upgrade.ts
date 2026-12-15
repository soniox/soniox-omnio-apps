import { z } from "zod";
import { action, bookingCode, lastName, md, quoteSay } from "./kit.ts";

export default action({
  name: "quote_upgrade",
  description: md`
    Quote upgrading every traveler on one flight of a booking from Economy to
    Business. Shows the price difference on screen.
  `,
  input: z.strictObject({
    booking_code: bookingCode,
    last_name: lastName,
    segment_id: z.string().max(4).describe("S1, S2… from find_booking"),
  }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);
    const q = s.quoteUpgrade(sandbox, b.code, i.segment_id);

    return { say: quoteSay(q), show: q };
  },
});
