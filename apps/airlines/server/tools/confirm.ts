import { z } from "zod";
import { action, bookingSay, md, REVIEW_MIN_MS } from "./kit.ts";

export default action({
  name: "confirm",
  description: md`
    Commit a quote (a booking, bags, upgrade, meal or rebooking). Only after the
    traveler clearly said yes to that exact quote. Confirming the same quote twice
    changes nothing.
  `,
  input: z.strictObject({ quote_id: z.string().max(12).describe("quote_id from the latest quote") }),
  run: (s, sandbox, i, ctx) => {
    // The agent can't confirm a quote in the seconds after it appears: the traveler hasn't heard it yet.
    const r = s.confirm(sandbox, i.quote_id, { minAgeMs: ctx.tap ? 0 : REVIEW_MIN_MS });

    return {
      say: {
        done: r.message,
        ...(r.kind === "booking" ? { booking_code: r.booking.code, note: "The code is on screen. Read it out only if the traveler asks." } : {}),
        next: "Close the loop out loud now: say in a sentence what's done and the key outcome (booked, the new flight, the bag or upgrade added and what it cost), then ask if there's anything else.",
        booking: bookingSay(r.booking),
      },
      show: r,
    };
  },
});
