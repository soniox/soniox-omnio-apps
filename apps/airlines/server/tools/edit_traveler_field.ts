import { z } from "zod";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "edit_traveler_field",
  description: md`
    Correct only the specified traveler's specified field. Read its current value
    first. Copy the exact letters the traveler named, without neighboring letters:
    "Y to I" or "I instead of Y" means find="Y", replace_with="I".
    For "second letter" set position=2 and find to the current second letter.
    For repeated matches use position. Never try a different field or letter
    to make a correction work. For a full name or contact use enter_travelers.
  `,
  input: z.strictObject({
    traveler: z.number().int().min(1).max(MAX_PASSENGERS * 2).describe("1 for the first traveler on the form"),
    field: z.enum(["first_name", "last_name", "nationality", "document_number", "document_country", "frequent_flyer"]),
    find: z.string().min(1).max(20).describe("Old text, case insensitive"),
    position: z.number().int().min(1).max(60).optional().describe("Start of find, counting from 1. Omit for a unique match."),
    replace_with: z.string().max(20).describe("What goes in their place; empty to remove them"),
  }),
});
