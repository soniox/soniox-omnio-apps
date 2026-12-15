import { z } from "zod";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { seatsTogether, seatWithPosition } from "../schedule.ts";
import { action, cabin, flightId, md } from "./kit.ts";

export default action({
  name: "choose_seats",
  description: md`
    Put the seats the traveler wants on one flight on screen, one per traveler.
    Checks they're free and in the right cabin.
  `,
  input: z.strictObject({
    flight_id: flightId,
    cabin,
    seats: z.array(z.string().max(4)).min(1).max(MAX_PASSENGERS).describe('Seat numbers like "14A"'),
  }),
  run: (s, sandbox, i) => {
    const seats = s.checkSeats(sandbox, i.flight_id, i.cabin, i.seats, i.seats.length);
    const map = s.seatMap(sandbox, i.flight_id);

    return {
      say: { flight_id: i.flight_id, seats: seats.map((x) => seatWithPosition(map.aircraft, x)), together: seatsTogether(map.aircraft, seats) },
      show: { flightId: i.flight_id, seats },
    };
  },
});
