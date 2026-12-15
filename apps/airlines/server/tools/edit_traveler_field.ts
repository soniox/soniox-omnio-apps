import { z } from "zod";
import { MAX_PASSENGERS } from "../../shared/types.ts";
import { md, screenTool } from "./kit.ts";

export default screenTool({
  name: "edit_traveler_field",
  description: md`
    Change a few letters in a field already on the traveler form, exactly: replaces
    the text in \`find\` with \`replace_with\` (empty to remove it). Use it for every
    spoken correction of letters ("remove the Y", "I instead of Y", "double s");
    never retype the whole value. Give \`find\` enough letters to be unique ("ya"
    rather than "a"), and change only the letters they named ("K instead of C"
    changes the C alone). Name the field just discussed, usually the last one you
    filled or read back; the tool applies the fix where the letters are (the field
    just discussed first) and says so in applied_to. The result spells the new
    value for you to read back.
  `,
  input: z.strictObject({
    traveler: z.number().int().min(1).max(MAX_PASSENGERS * 2).describe("1 for the first traveler on the form"),
    field: z.enum(["first_name", "last_name", "nationality", "document_number", "document_country", "frequent_flyer"]),
    find: z.string().min(1).max(20).describe("The letters to change, as they are now in the field (case doesn't matter)"),
    replace_with: z.string().max(20).describe("What goes in their place; empty to remove them"),
  }),
});
