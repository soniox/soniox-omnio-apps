// The assistant's tools, defined once: the backend sends them, and the page runs them with
// handlers whose arguments are typed from these schemas (toolHandlersFor). set_fields is
// generated from the form schema, so a new field needs no change here, and its arguments are
// typed only as field ids to values. All are function tools the browser runs; set_identity
// (once complete) and submit_claim go on to the backend.
import { defineFunctionTool } from "@soniox/client";
import { FIELDS, type Field, STEPS } from "./form.ts";

const FORMATS: Partial<Record<Field["kind"], string>> = {
  date: "YYYY-MM-DD",
  time: "HH:MM, 24-hour",
  policy: "two letters and seven digits",
  vin: "17 characters, as heard",
  email: "as spelled",
  phone: "digits, with + and country code if given",
  longtext: "their words, lightly cleaned up, first person",
};

const property = (field: Field) => {
  // The instructions don't list the fields: this description is all the assistant knows about each.
  const appears = field.when ? `Only on the form when ${field.when.field} is ${field.when.is}` : undefined;
  const description = [field.label, FORMATS[field.kind], field.hint, appears].filter(Boolean).join(". ");
  switch (field.kind) {
    case "select":
      return { type: "string", enum: field.options, description };
    case "multi":
      return {
        type: "array",
        items: { type: "string", enum: field.options },
        description: `${description}. The full list: it replaces what's there`,
      };
    case "yesno":
      return { type: "string", enum: ["yes", "no"], description };
    case "check":
      return { type: "boolean", description: `${description}. Only after they clearly say yes to it` };
    default:
      return { type: "string", description };
  }
};

const ids = FIELDS.map((f) => f.id);
const steps = STEPS.map((s) => s.number);
const noArguments = { type: "object", properties: {} } as const;

const fn = <const N extends string, const P extends Record<string, unknown> = typeof noArguments>(name: N, description: string, parameters?: P) =>
  defineFunctionTool({ name, description, parameters: (parameters ?? noArguments) as P, timeout_seconds: 20 });

export const TOOLS = [
  fn(
    "set_identity",
    "Put who's calling on their verification screen as soon as they say it: the full name, date of birth and policy number, any of them, in one call per answer. Each value is checked for its format and shows on screen at once; the result says what was rejected and why, and what's still missing. Once all three are in, they're verified against the policy on file: on a match the claim form opens at step 1 with what's on file filled in (policy number, name and date of birth locked, plus address, email, phone and their car), as the form state shows. If they don't match, it says so; correct what they correct with another call. Nothing on the claim form can be filled in until they're verified.",
    {
      type: "object",
      properties: {
        full_name: { type: "string", description: "First and last name, as they said it" },
        date_of_birth: { type: "string", description: "YYYY-MM-DD" },
        policy_number: { type: "string", description: "Two letters and seven digits, e.g. SI1234567" },
      },
    },
  ),
  fn(
    "set_fields",
    "Fill in or correct any number of claim form fields, on any step, at once. Put everything you've just heard in one call. The app checks each value: the result lists what was saved, and what was rejected and why. What's still needed is in the form state. Only once they're verified (set_identity); the policy number, name and date of birth are locked.",
    { type: "object", properties: Object.fromEntries(FIELDS.map((f) => [f.id, property(f)])) },
  ),
  fn("clear_fields", "Empty fields the person wants removed.", {
    type: "object",
    properties: { ids: { type: "array", items: { type: "string", enum: ids } } },
    required: ["ids"],
  }),
  fn("undo", "Undo your last change (set_fields or clear_fields), when they say undo or that wasn't right."),
  fn(
    "confirm_step",
    "Mark a step as right, after the caller says everything on it is right: it turns green, and the next step opens. Refused if the step still has required fields empty, or a step before it isn't confirmed. Changing anything on a confirmed step takes its confirmation back.",
    {
      type: "object",
      properties: { step: { type: "integer", enum: steps } },
      required: ["step"],
    },
  ),
  fn(
    "go_to_step",
    `Show one step of the claim form on their screen: ${STEPS.map((s) => `${s.number} ${s.title}`).join(", ")}. A later step opens only once every step before it is confirmed (confirm_step); earlier steps always open.`,
    {
      type: "object",
      properties: { step: { type: "integer", enum: steps } },
      required: ["step"],
    },
  ),
  fn(
    "show_fields",
    "Point at the fields you're asking about, in the same turn as the question: their step and section open on screen (the others fold), they scroll into view and light up, and the first gets the cursor. Call it every time you ask for something specific.",
    {
      type: "object",
      properties: { ids: { type: "array", items: { type: "string", enum: ids }, description: "Exactly the fields this question asks for, no more, in the order you ask" } },
      required: ["ids"],
    },
  ),
  fn("focus_field", "Scroll to a field, highlight it and put the cursor in it, so the person can see it or type it.", {
    type: "object",
    properties: { id: { type: "string", enum: ids } },
    required: ["id"],
  }),
  fn(
    "submit_claim",
    "File the claim. Only after both agreements are ticked and they ask you to send it. Returns the claim code (like IC2026123), or what's still missing.",
  ),
  fn(
    "end_call",
    "End the call. Use it whenever the call is over: after the claim is filed and they say thanks, bye or that there's nothing else, or whenever they ask you to end or hang up. Say a short goodbye in the same turn; the call ends once it has played.",
  ),
];
