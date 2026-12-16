import { z } from "zod";
import { DOC_TYPES, GENDERS, MAX_PASSENGERS } from "../../shared/types.ts";
import { md, name, screenTool } from "./kit.ts";

export default screenTool({
  name: "enter_travelers",
  description: md`
    After choosing flights, fill or correct the form with just the details given.
    Use the document's Latin spelling when known. For names in any other script,
    enter a proposed transliteration, not a translation, for the traveler to check.
    Use edit_traveler_field for individual letters. The result reports the actual
    form values and what is still required. Only the form goes into quote_booking.
  `,
  input: z.strictObject({
    travelers: z
      .array(
        z.strictObject({
          traveler: z.number().int().min(1).max(MAX_PASSENGERS * 2).describe("Which traveler on the form, from 1: a new person goes in the next empty one"),
          replace_person: z.boolean().optional().describe("Only for an explicitly different person. Clears prior details. Never for spelling or transliteration."),
          first_name: name.optional().describe("Given name in Latin letters"),
          last_name: name.optional().describe("Family name in Latin letters. Never infer or copy it from another person."),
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
      .strictObject({
        email: z.string().max(120).optional().describe("Exact address. Join dictated letters and name parts directly; add punctuation only when spoken. Spelled initials override name spelling."),
        phone: z.string().max(40).optional().describe("Full number including country code; never complete missing digits"),
      })
      .optional()
      .describe("The booking's contact for travel updates"),
  }),
});
