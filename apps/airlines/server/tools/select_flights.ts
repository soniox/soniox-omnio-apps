import { z } from "zod";
import { flightId, md, screenTool } from "./kit.ts";

export default screenTool({
  name: "select_flights",
  description: md`
    Select or change only flights the traveler chose in the latest search.
    Pick the outbound first, then the return. Send both together if they
    specified both. Omitted legs keep their current picks. Never select an
    option just to describe it. A complete selection opens the traveler form.
  `,
  input: z.strictObject({ outbound_flight_id: flightId.optional(), return_flight_id: flightId.optional() }),
});
