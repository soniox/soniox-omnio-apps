import { z } from "zod";
import { MAX_BAGS, MAX_PASSENGERS, MEALS, PAX_TYPES } from "../../shared/types.ts";
import { action, cabin, flightId, md, name, quoteSay } from "./kit.ts";

const seats = z.array(z.strictObject({ flight_id: flightId, seats: z.array(z.string().max(4)).max(MAX_PASSENGERS) })).max(2).optional();

export default action({
  name: "quote_booking",
  description: md`
    Price a new booking and show the review on screen: the flights, the travelers
    and contact from the traveler form on screen, seats and the total. Fill the form
    first with enter_travelers; if something is missing or wrong, the error says
    what. Seats you don't pass are assigned side by side. Doesn't book anything.
  `,
  // The assistant passes the flights and seats; the browser adds the travelers and contact from the form.
  toolInput: z.strictObject({
    outbound_flight_id: flightId,
    return_flight_id: flightId.optional(),
    cabin,
    seats: seats.describe("Seats chosen per flight, in the order of the travelers on screen"),
  }),
  input: z.strictObject({
    outbound_flight_id: flightId,
    return_flight_id: flightId.optional(),
    cabin,
    passengers: z
      .array(
        z.strictObject({
          first_name: name,
          last_name: name,
          type: z.enum(PAX_TYPES).optional(),
          gender: z.string().max(20).nullish(),
          date_of_birth: z.string().max(12).nullish(),
          nationality: z.string().max(60).nullish(),
          document: z
            .strictObject({ type: z.string().max(20).nullish(), number: z.string().max(30).nullish(), country: z.string().max(60).nullish(), expiry: z.string().max(12).nullish() })
            .nullish(),
          frequent_flyer: z.string().max(30).nullish(),
          bags: z.number().int().min(0).max(MAX_BAGS).nullish(),
          meal: z.enum(MEALS).nullish(),
        }),
      )
      .min(1)
      .max(MAX_PASSENGERS * 2),
    contact: z.strictObject({ email: z.string().max(120).nullish(), phone: z.string().max(40).nullish() }).nullish(),
    insurance: z.boolean().nullish(),
    seats: seats.describe("Seats chosen per flight, in the same order as passengers"),
  }),
  run: (s, sandbox, i) => {
    const q = s.quoteBooking(sandbox, {
      outboundFlightId: i.outbound_flight_id,
      returnFlightId: i.return_flight_id,
      cabin: i.cabin,
      passengers: i.passengers.map((p) => ({
        firstName: p.first_name,
        lastName: p.last_name,
        type: p.type,
        gender: p.gender,
        birthDate: p.date_of_birth,
        nationality: p.nationality,
        document: p.document,
        frequentFlyer: p.frequent_flyer,
        bags: p.bags ?? undefined,
        meal: p.meal ?? undefined,
      })),
      contact: i.contact,
      insurance: i.insurance ?? false,
      seats: Object.fromEntries((i.seats ?? []).map((x) => [x.flight_id, x.seats])),
    });

    return { say: quoteSay(q), show: q };
  },
});
