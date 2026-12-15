import { z } from "zod";
import { flightId, md, screenTool } from "./kit.ts";

export default screenTool({
  name: "select_flights",
  description: md`
    Select the flight the traveler chose from the results on screen. A round trip
    goes one leg at a time: select the outbound, and the return options then show on
    screen for the traveler to choose from. Never choose a flight for them.
  `,
  input: z.strictObject({ outbound_flight_id: flightId.optional(), return_flight_id: flightId.optional() }),
});
