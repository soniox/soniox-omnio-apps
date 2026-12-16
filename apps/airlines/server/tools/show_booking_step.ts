import { z } from "zod";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "show_booking_step",
  description: md`
    Navigate within an unbooked trip. For "show other flights" or "what other
    options were there?" open outbound_flights (return_flights if specified)
    before comparing. Keeps the picks. Show extras after the traveler checks
    the form and agrees to continue. On the travelers step, form_section opens a
    traveler's part of the form (1, 2…) or the contact (email, phone). Going back
    withdraws the review.
  `,
  input: z.strictObject({
    step: z.enum(["outbound_flights", "return_flights", "travelers", "extras", "review"]),
    form_section: z.union([z.literal("contact"), z.number().int().min(1).max(MAX_PASSENGERS * 2)]).optional(),
  }),
});
