// Date checks for the traveler form, run as soon as a date is given (by the assistant or
// typed), so a passport that expired in 1995 is caught at once. The server
// checks the same again before quoting (server/traveler.ts).
import type { PaxType } from "./types.ts";

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

export function ageOn(birthDate: string, day: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);

  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** An age as people say it: "6 months old", "18 years old". */
export function ageWords(birthDate: string, day: string): string {
  const years = ageOn(birthDate, day);
  if (years >= 2) {
    return `${years} years old`;
  }
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  const months = (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);

  return months < 1 ? "under a month old" : `${months} month${months > 1 ? "s" : ""} old`;
}

/** Problems with a traveler's dates, written to be read out; empty when fine or not given yet. */
export function dateProblems(
  who: string,
  t: { type: PaxType; birthDate: string; docExpiry: string },
  trip: { today: string; first: string; last: string },
): { field: "birthDate" | "docExpiry"; message: string }[] {
  const out: { field: "birthDate" | "docExpiry"; message: string }[] = [];
  if (t.birthDate) {
    if (!isDate(t.birthDate)) {
      out.push({ field: "birthDate", message: `${who}'s date of birth isn't a real date.` });
    } else if (t.birthDate > trip.today) {
      out.push({ field: "birthDate", message: `${who}'s date of birth is in the future.` });
    } else {
      const age = ageOn(t.birthDate, trip.first);
      const ageLast = ageOn(t.birthDate, trip.last);
      if (age > 120) {
        out.push({ field: "birthDate", message: `${who}'s date of birth makes them over 120.` });
      } else if (t.type === "adult" && age < 12) {
        out.push({ field: "birthDate", message: `That date of birth makes ${who} ${ageWords(t.birthDate, trip.first)} on the day of travel, but this place on the form is for an adult (12 or older). The date may be wrong; if it's right, search again as a ${age < 2 ? "infant" : "child"}.` });
      } else if (t.type === "child" && (age < 2 || age > 11)) {
        out.push({ field: "birthDate", message: `That date of birth makes ${who} ${ageWords(t.birthDate, trip.first)} on the day of travel, but this place on the form is for a child (2 to 11). The date may be wrong; if it's right, search again as ${age < 2 ? "an infant" : "an adult"}.` });
      } else if (t.type === "infant" && ageLast >= 2) {
        out.push({
          field: "birthDate",
          message:
            age >= 2
              ? `That date of birth makes ${who} ${ageWords(t.birthDate, trip.first)} on the day of travel, but this place on the form is for an infant under 2. The date is probably misheard: check it against the age they gave.`
              : `${who} turns 2 before the last flight, so needs their own seat as a child for the whole trip. Search again with a child instead of an infant.`,
        });
      }
    }
  }
  if (t.docExpiry) {
    if (!isDate(t.docExpiry)) {
      out.push({ field: "docExpiry", message: `${who}'s document expiry isn't a real date.` });
    } else if (t.docExpiry < trip.today) {
      out.push({ field: "docExpiry", message: `${who}'s document expired already. They need a valid passport or ID card to fly.` });
    } else if (t.docExpiry < trip.last) {
      out.push({ field: "docExpiry", message: `${who}'s document expires before the trip ends. It must be valid until the last flight.` });
    }
  }

  return out;
}
