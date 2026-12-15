// Which form fields a question of the assistant asks about, from its words.
// The assistant is told to point at the fields it asks about (show_fields),
// but doesn't always; this is the fallback, so "And your date of birth?"
// still brings that field into view.
import { FIELDS, isEmpty, type Values, visible } from "../../shared/form.ts";

/** How each field is asked about. Checked in this order, so the more specific phrases win. */
const ASKED: [id: string, phrase: RegExp][] = [
  ["date_of_birth", /\b(date of birth|birth ?date|birthday|born)\b/],
  ["other_policy", /\btheir policy\b/],
  ["policy_number", /\bpolicy number\b/],
  ["other_insurer", /\b(insurer|insurance company|insured with|who insures)\b/],
  ["email", /\be-?mail\b/],
  ["address", /\b(home address|address|where do you live)\b/],
  ["full_name", /\b(full name|your name)\b/],
  ["other_name", /\b(their name|driver'?s name|name of the (other )?driver)\b/],
  ["other_phone", /\btheir (phone|number)\b/],
  ["phone", /\b(phone|number to reach you)\b/],
  ["vin", /\b(vin|vehicle identification)\b/],
  ["other_plate", /\b(their|the other (car|driver)'?s?) (license )?plate\b/],
  ["plate", /\b(plate|registration)\b/],
  ["make", /\bmake\b/],
  ["model", /\bmodel\b/],
  ["year", /\byear\b/],
  ["other_color", /\bcolou?r\b/],
  ["damage", /\b(damage|damaged|dented|where on (the|your) car|which (part|side))\b/],
  ["drivable", /\b(drivable|driveable|still (be )?driv|can you (still )?drive)/],
  ["accident_time", /\b(what time|around when|time of)\b/],
  ["accident_date", /\b(what day|which day|what date|when did|when was)\b/],
  ["location", /\b(where did|where was|where were|where it happened|which street|what street|intersection|location)\b/],
  ["conditions", /\b(road|weather|wet|icy|raining|dark)\b/],
  ["fault", /\b(fault|to blame|whose)\b/],
  ["police_report", /\breport number\b/],
  ["police_called", /\bpolice\b/],
  ["injury_details", /\b(who was hurt|how (were|was) they hurt|injuries)\b/],
  ["injured", /\b(hurt|injur(ed|y))\b/],
  ["description", /\b(in your own words|describe|tell me what happened)\b/],
];

const byId = new Map(FIELDS.map((f) => [f.id, f]));

/**
 * The fields a question asks about that still need an answer, in the order
 * they're mentioned. Nothing for a sentence that isn't a question.
 */
export function fieldsAskedIn(text: string, values: Values, invalid: Record<string, string>): string[] {
  const said = text.replace(/\[[^\]]*\]/g, " ").toLowerCase();
  if (!said.includes("?")) {
    return [];
  }
  const open = (id: string) => {
    const field = byId.get(id);
    return Boolean(field && field.kind !== "check" && visible(field, values) && (isEmpty(values[id]) || invalid[id]));
  };
  // Words already taken by a more specific phrase ("their phone") don't count again ("phone").
  const found: { id: string; at: number; end: number }[] = [];
  for (const [id, phrase] of ASKED) {
    const match = phrase.exec(said);
    if (!match) continue;
    const at = match.index;
    const end = at + match[0].length;
    if (found.some((f) => at < f.end && end > f.at)) continue;
    if (open(id)) found.push({ id, at, end });
  }

  return found.sort((a, b) => a.at - b.at).map((f) => f.id);
}
