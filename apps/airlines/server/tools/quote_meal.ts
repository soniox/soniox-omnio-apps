import { z } from "zod";
import { MEALS } from "../../shared/types.ts";
import { action, bookingCode, lastName, md, quoteSay } from "./kit.ts";

export default action({
  name: "quote_meal",
  description: md`Quote changing one traveler's meal on all upcoming flights of a booking (free).`,
  input: z.strictObject({
    booking_code: bookingCode,
    last_name: lastName,
    passenger_id: z.string().max(4),
    meal: z.enum(MEALS),
  }),
  run: (s, sandbox, i) => {
    const b = s.findBooking(sandbox, i.booking_code, i.last_name);
    const q = s.quoteMeal(sandbox, b.code, i.passenger_id, i.meal);

    return { say: quoteSay(q), show: q };
  },
});
