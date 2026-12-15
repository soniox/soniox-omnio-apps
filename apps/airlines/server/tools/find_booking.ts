import { z } from "zod";
import { action, bookingCode, bookingSay, lastName, md } from "./kit.ts";

export default action({
  name: "find_booking",
  description: md`
    Open an existing booking on the Manage tab, by booking code and the last name of
    a traveler on it. Call it with what you heard: it forgives a misheard name and
    one misheard character, so never ask to spell. The result lists travelers
    (passenger_id) and flights (segment_id) for the change tools, flight statuses,
    and what can be changed on this booking.
  `,
  input: z.strictObject({ booking_code: bookingCode, last_name: lastName }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);

    return { say: bookingSay(b), show: b };
  },
});
