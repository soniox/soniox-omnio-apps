import { z } from "zod";
import { MAX_BAGS, MAX_PASSENGERS, MEALS } from "../../shared/types.ts";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "set_extras",
  description: md`
    On the seats and extras step: set a traveler's meal or checked bags, or travel
    insurance for everyone, as the traveler asks. Shows the step. Prices are in
    airline_info extras; the review gives the total.
  `,
  input: z.strictObject({
    traveler: z.number().int().min(1).max(MAX_PASSENGERS * 2).optional().describe("1 for the first traveler; required for meal and bags"),
    meal: z.enum(MEALS).optional(),
    bags: z.number().int().min(0).max(MAX_BAGS).optional().describe("Checked bags for that traveler in total"),
    insurance: z.boolean().optional().describe("Travel insurance for all travelers"),
  }),
});
