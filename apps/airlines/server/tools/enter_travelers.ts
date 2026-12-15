import { z } from "zod";
import { DOC_TYPES, GENDERS, MAX_PASSENGERS } from "../../shared/types.ts";
import { md, name, screenTool } from "./kit.ts";

export default screenTool({
  name: "enter_travelers",
  description: md`
    Fill the traveler form on screen as you hear the details (names, gender, date of
    birth, nationality, document, frequent flyer, and the contact email and phone),
    after the flights are picked and before quoting, so the traveler sees them and
    can fix or type them. Fill each field the moment you hear it, even alone (a
    first name before the last name). Call it again with anything new. To change
    letters in a value already there, use edit_traveler_field instead. The form then
    opens the section with the next missing field (a traveler, or the contact); the
    result says which section is on screen and what's still missing. quote_booking
    uses what's on the form.
  `,
  input: z.strictObject({
    travelers: z
      .array(
        z.strictObject({
          traveler: z.number().int().min(1).max(MAX_PASSENGERS * 2).describe("Which traveler on the form, from 1: a new person goes in the next empty one"),
          replace_person: z.boolean().optional().describe("Only when the traveler asked to replace the person already in that slot"),
          first_name: name.optional(),
          last_name: name.optional(),
          gender: z.enum(GENDERS).optional().describe("As on their document; ask, never guess from a name"),
          date_of_birth: z.string().max(12).optional().describe("YYYY-MM-DD"),
          nationality: z.string().max(60).optional().describe("The country's English name"),
          document: z
            .strictObject({
              type: z.enum(DOC_TYPES).optional(),
              number: z.string().max(30).optional(),
              country: z.string().max(60).optional().describe("Issuing country, its English name"),
              expiry: z.string().max(12).optional().describe("YYYY-MM-DD"),
            })
            .optional()
            .describe("Passport or national ID: required on international trips (the form says when)."),
          frequent_flyer: z.string().max(30).optional(),
        }),
      )
      .max(MAX_PASSENGERS * 2)
      .optional()
      .describe("The travelers you have something for, each with its slot number (adults first, then children, then infants). Only the fields you heard: the rest stay as they are."),
    contact: z
      .strictObject({ email: z.string().max(120).optional(), phone: z.string().max(40).optional().describe("With the country code") })
      .optional()
      .describe("The booking's contact for travel updates"),
  }),
});
