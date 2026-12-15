import { z } from "zod";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { allSeats, seatPosition, seatWithPosition } from "../schedule.ts";
import { action, cabin, flightId, md } from "./kit.ts";

export default action({
  name: "seat_map",
  description: md`
    Open the seat map of one flight on screen and get free seats side by side for
    the party. Use when the traveler cares where they sit.
  `,
  input: z.strictObject({
    flight_id: flightId,
    cabin,
    passengers: z.number().int().min(1).max(MAX_PASSENGERS).describe("Travelers who need a seat: adults and children, not infants"),
  }),
  run: (s, sandbox, i) => {
    const map = s.seatMap(sandbox, i.flight_id);
    const together = s.seatSuggestions(sandbox, i.flight_id, i.cabin, i.passengers);
    const taken = new Set(map.taken);
    const free = allSeats(map.aircraft, i.cabin).filter((x) => !taken.has(x));
    const byPosition = (p: string) => free.filter((x) => seatPosition(map.aircraft, x) === p).slice(0, 10);
    const pos = (x: string) => seatWithPosition(map.aircraft, x);

    return {
      say: {
        shown_on_screen: true,
        flight_id: i.flight_id,
        aircraft: map.aircraft,
        free_seats_together: together.map((g) => g.map(pos).join(" + ")),
        free_window_seats: byPosition("window"),
        free_aisle_seats: byPosition("aisle"),
        ...(together.length ? {} : { note: "No seats side by side left in this cabin." }),
        positions: "Only these positions are facts: say window, aisle or middle only as listed here.",
        other_seats: "These lists are a sample. Every free seat is in the seat_map state. For a seat the traveler names, check there or just call choose_seats: never say it's taken unless one of them says so.",
      },
      show: { map, cabin: i.cabin, suggestions: together },
    };
  },
});
