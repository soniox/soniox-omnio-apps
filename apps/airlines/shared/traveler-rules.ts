// The traveler form's rules, in one place: the form shows them per field as
// you type, the server enforces them before quoting, and the assistant reads each
// field's rule and current state with the screen. Messages are written to be
// read out.
import { ageOn, ageWords } from "./traveler-dates.ts";
import { DOC_TYPES, GENDERS, type PaxType } from "./types.ts";

export type FieldKey = "firstName" | "lastName" | "gender" | "birthDate" | "nationality" | "docType" | "docNumber" | "docCountry" | "docExpiry" | "frequentFlyer";

/** A traveler as the form holds them: plain strings, "" when not given yet. */
export interface TravelerFields {
  type: PaxType;
  firstName: string;
  lastName: string;
  gender: string;
  birthDate: string;
  nationality: string;
  docType: string;
  docNumber: string;
  docCountry: string;
  docExpiry: string;
  frequentFlyer: string;
}

export interface TripContext {
  /** YYYY-MM-DD */
  today: string;
  first: string;
  last: string;
  /** Crossing a border: nationality and a document are required (the airline sends them to the authorities). */
  international: boolean;
}

export const NAME_MAX = 40;
export const DOC_NUMBER = { min: 5, max: 20 };
export const FF_NUMBER = { min: 5, max: 16 };
/** A document can't be valid for longer than this from today. */
export const DOC_MAX_YEARS = 15;

/**
 * Whether every letter is Latin (accents are fine). Passports print names in Latin
 * letters, and places are named in English, whatever language the traveler speaks.
 */
export const latinScript = (s: string) => !/\p{L}/u.test(s.replace(/\p{Script=Latin}/gu, ""));

const NAME = /^[\p{L}][\p{L}' -]*[\p{L}]$|^[\p{L}]$/u;
const PLACE = /^[\p{L}][\p{L}' .-]*[\p{L}.]$/u;
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
const blank = (x: string | null | undefined) => !x || !x.trim();
/** "2 Dec 2026", for messages. */
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const addYears = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;

/** Which fields a traveler must fill on this trip. */
export function requiredFields(ctx: Pick<TripContext, "international">): FieldKey[] {
  const base: FieldKey[] = ["firstName", "lastName", "gender", "birthDate"];

  return ctx.international ? [...base, "nationality", "docType", "docNumber", "docCountry", "docExpiry"] : base;
}

/** Each field's rule in words, for the form's hints and for the assistant. */
export function fieldRule(field: FieldKey, type: PaxType, ctx: TripContext): string {
  const req = requiredFields(ctx).includes(field) ? "required" : "optional";
  switch (field) {
    case "firstName":
    case "lastName":
      return `${req}; as on the document, in Latin letters: letters, spaces, hyphens and apostrophes, up to ${NAME_MAX}`;
    case "gender":
      return `${req}; as on the document: ${GENDERS.join(", ")}`;
    case "birthDate":
      return `${req}; ${type === "adult" ? `12 or older on ${day(ctx.first)}` : type === "child" ? `2 to 11 on ${day(ctx.first)}` : `under 2 on ${day(ctx.last)}`}`;
    case "nationality":
      return `${req}${ctx.international ? " (international trip)" : ""}; a country, in English`;
    case "docType":
      return `${req}${ctx.international ? " (international trip)" : ""}; ${DOC_TYPES.join(" or ")}`;
    case "docNumber":
      return `${req}; ${DOC_NUMBER.min} to ${DOC_NUMBER.max} letters and digits, best typed by the traveler`;
    case "docCountry":
      return `${req}; the issuing country, in English`;
    case "docExpiry":
      return `${req}; valid until at least ${day(ctx.last)}`;
    case "frequentFlyer":
      return `optional; ${FF_NUMBER.min} to ${FF_NUMBER.max} letters and digits`;
  }
}

/** What's wrong with each field, if anything; a required field left empty says so. */
export function travelerErrors(who: string, t: TravelerFields, ctx: TripContext): Partial<Record<FieldKey, string>> {
  const e: Partial<Record<FieldKey, string>> = {};
  const required = requiredFields(ctx);
  for (const f of required) {
    if (blank(t[f])) {
      e[f] = "Required";
    }
  }
  for (const f of ["firstName", "lastName"] as const) {
    const v = t[f].trim().replace(/\s+/g, " ");
    if (v && !latinScript(v)) {
      e[f] = "In Latin letters, as printed on the passport";
    } else if (v && (v.length > NAME_MAX || !NAME.test(v))) {
      e[f] = `Letters only (spaces, hyphens and apostrophes are fine), up to ${NAME_MAX}`;
    }
  }
  if (t.gender && !(GENDERS as readonly string[]).includes(t.gender)) {
    e.gender = `One of ${GENDERS.join(", ")}`;
  }
  const dob = t.birthDate.trim();
  if (dob) {
    if (!isDate(dob)) {
      e.birthDate = "Not a real date";
    } else if (dob > ctx.today) {
      e.birthDate = "In the future";
    } else {
      const age = ageOn(dob, ctx.first);
      const words = ageWords(dob, ctx.first);
      if (age > 120) {
        e.birthDate = "Over 120 years ago";
      } else if (t.type === "adult" && age < 12) {
        e.birthDate = `Makes ${who} ${words} on the day of travel; adults are 12 or older`;
      } else if (t.type === "child" && (age < 2 || age > 11)) {
        e.birthDate = `Makes ${who} ${words} on the day of travel; children are 2 to 11`;
      } else if (t.type === "infant" && ageOn(dob, ctx.last) >= 2) {
        e.birthDate = age >= 2 ? `Makes ${who} ${words} on the day of travel; infants are under 2` : `${who} turns 2 before the last flight, so needs a seat as a child`;
      }
    }
  }
  for (const f of ["nationality", "docCountry"] as const) {
    const v = t[f].trim();
    if (v && (v.length > 40 || !PLACE.test(v) || !latinScript(v))) {
      e[f] = "A country's name in English";
    }
  }
  if (t.docType && !(DOC_TYPES as readonly string[]).includes(t.docType)) {
    e.docType = "Passport or ID card";
  }
  const num = t.docNumber.replace(/[\s-]/g, "");
  if (num && !new RegExp(`^[A-Za-z0-9]{${DOC_NUMBER.min},${DOC_NUMBER.max}}$`).test(num)) {
    e.docNumber = `${DOC_NUMBER.min} to ${DOC_NUMBER.max} letters and digits`;
  }
  const exp = t.docExpiry.trim();
  if (exp) {
    if (!isDate(exp)) {
      e.docExpiry = "Not a real date";
    } else if (exp < ctx.today) {
      e.docExpiry = "Already expired";
    } else if (exp < ctx.last) {
      e.docExpiry = `Expires before the trip ends (${day(ctx.last)})`;
    } else if (exp > addYears(ctx.today, DOC_MAX_YEARS)) {
      e.docExpiry = `More than ${DOC_MAX_YEARS} years away: check the date`;
    }
  }
  // A document is all or nothing, even where it's optional.
  const docParts = [t.docType, t.docNumber, t.docCountry, t.docExpiry];
  if (docParts.some((x) => !blank(x))) {
    for (const f of ["docType", "docNumber", "docCountry", "docExpiry"] as const) {
      if (blank(t[f]) && !e[f]) {
        e[f] = "Required once a document is given";
      }
    }
  }
  const ff = t.frequentFlyer.replace(/[\s-]/g, "");
  if (ff && !new RegExp(`^[A-Za-z0-9]{${FF_NUMBER.min},${FF_NUMBER.max}}$`).test(ff)) {
    e.frequentFlyer = `${FF_NUMBER.min} to ${FF_NUMBER.max} letters and digits`;
  }

  return e;
}

// ── Contact ──────────────────────────────────────────────────────────────────

/** Calling codes with their national number lengths (digits after the code) and how to group them. */
export const PHONE_COUNTRIES: { iso: string; name: string; code: string; min: number; max: number; groups: number[] }[] = [
  { iso: "US", name: "United States", code: "1", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "CA", name: "Canada", code: "1", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "GB", name: "United Kingdom", code: "44", min: 10, max: 10, groups: [4, 6] },
  { iso: "IE", name: "Ireland", code: "353", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "FR", name: "France", code: "33", min: 9, max: 9, groups: [1, 2, 2, 2, 2] },
  { iso: "DE", name: "Germany", code: "49", min: 10, max: 11, groups: [3, 4, 4] },
  { iso: "NL", name: "Netherlands", code: "31", min: 9, max: 9, groups: [1, 4, 4] },
  { iso: "BE", name: "Belgium", code: "32", min: 8, max: 9, groups: [3, 2, 2, 2] },
  { iso: "ES", name: "Spain", code: "34", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "PT", name: "Portugal", code: "351", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "IT", name: "Italy", code: "39", min: 9, max: 10, groups: [3, 3, 4] },
  { iso: "CH", name: "Switzerland", code: "41", min: 9, max: 9, groups: [2, 3, 2, 2] },
  { iso: "AT", name: "Austria", code: "43", min: 10, max: 11, groups: [3, 4, 4] },
  { iso: "DK", name: "Denmark", code: "45", min: 8, max: 8, groups: [2, 2, 2, 2] },
  { iso: "SE", name: "Sweden", code: "46", min: 9, max: 9, groups: [2, 3, 2, 2] },
  { iso: "NO", name: "Norway", code: "47", min: 8, max: 8, groups: [3, 2, 3] },
  { iso: "FI", name: "Finland", code: "358", min: 9, max: 10, groups: [2, 3, 4] },
  { iso: "IS", name: "Iceland", code: "354", min: 7, max: 7, groups: [3, 4] },
  { iso: "PL", name: "Poland", code: "48", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "CZ", name: "Czechia", code: "420", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "HU", name: "Hungary", code: "36", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "SI", name: "Slovenia", code: "386", min: 8, max: 8, groups: [2, 3, 3] },
  { iso: "HR", name: "Croatia", code: "385", min: 8, max: 9, groups: [2, 3, 4] },
  { iso: "RS", name: "Serbia", code: "381", min: 8, max: 9, groups: [2, 3, 4] },
  { iso: "RO", name: "Romania", code: "40", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "GR", name: "Greece", code: "30", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "TR", name: "Türkiye", code: "90", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "GE", name: "Georgia", code: "995", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "UA", name: "Ukraine", code: "380", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "RU", name: "Russia", code: "7", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "KZ", name: "Kazakhstan", code: "7", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "UZ", name: "Uzbekistan", code: "998", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "AE", name: "United Arab Emirates", code: "971", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "QA", name: "Qatar", code: "974", min: 8, max: 8, groups: [4, 4] },
  { iso: "SA", name: "Saudi Arabia", code: "966", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "OM", name: "Oman", code: "968", min: 8, max: 8, groups: [4, 4] },
  { iso: "JO", name: "Jordan", code: "962", min: 9, max: 9, groups: [1, 4, 4] },
  { iso: "IL", name: "Israel", code: "972", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "EG", name: "Egypt", code: "20", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "MA", name: "Morocco", code: "212", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "ZA", name: "South Africa", code: "27", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "KE", name: "Kenya", code: "254", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "ET", name: "Ethiopia", code: "251", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "NG", name: "Nigeria", code: "234", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "GH", name: "Ghana", code: "233", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "IN", name: "India", code: "91", min: 10, max: 10, groups: [5, 5] },
  { iso: "LK", name: "Sri Lanka", code: "94", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "NP", name: "Nepal", code: "977", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "MV", name: "Maldives", code: "960", min: 7, max: 7, groups: [3, 4] },
  { iso: "TH", name: "Thailand", code: "66", min: 9, max: 9, groups: [2, 3, 4] },
  { iso: "MY", name: "Malaysia", code: "60", min: 9, max: 10, groups: [2, 4, 4] },
  { iso: "SG", name: "Singapore", code: "65", min: 8, max: 8, groups: [4, 4] },
  { iso: "ID", name: "Indonesia", code: "62", min: 9, max: 12, groups: [3, 4, 5] },
  { iso: "PH", name: "Philippines", code: "63", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "VN", name: "Vietnam", code: "84", min: 9, max: 10, groups: [2, 4, 4] },
  { iso: "CN", name: "China", code: "86", min: 11, max: 11, groups: [3, 4, 4] },
  { iso: "HK", name: "Hong Kong", code: "852", min: 8, max: 8, groups: [4, 4] },
  { iso: "TW", name: "Taiwan", code: "886", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "KR", name: "South Korea", code: "82", min: 9, max: 10, groups: [2, 4, 4] },
  { iso: "JP", name: "Japan", code: "81", min: 10, max: 10, groups: [2, 4, 4] },
  { iso: "AU", name: "Australia", code: "61", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "NZ", name: "New Zealand", code: "64", min: 8, max: 10, groups: [2, 3, 4] },
  { iso: "MX", name: "Mexico", code: "52", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "PA", name: "Panama", code: "507", min: 8, max: 8, groups: [4, 4] },
  { iso: "CR", name: "Costa Rica", code: "506", min: 8, max: 8, groups: [4, 4] },
  { iso: "JM", name: "Jamaica", code: "1", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "CO", name: "Colombia", code: "57", min: 10, max: 10, groups: [3, 3, 4] },
  { iso: "PE", name: "Peru", code: "51", min: 9, max: 9, groups: [3, 3, 3] },
  { iso: "BR", name: "Brazil", code: "55", min: 10, max: 11, groups: [2, 5, 4] },
  { iso: "AR", name: "Argentina", code: "54", min: 10, max: 10, groups: [2, 4, 4] },
  { iso: "CL", name: "Chile", code: "56", min: 9, max: 9, groups: [1, 4, 4] },
];

/** The country a full number belongs to, by the longest matching calling code ("+44 20…" → United Kingdom). */
export function phoneCountryOf(full: string, hint?: string): (typeof PHONE_COUNTRIES)[number] | null {
  const digits = full.replace(/\D/g, "");
  const matches = PHONE_COUNTRIES.filter((c) => digits.startsWith(c.code)).sort((a, b) => b.code.length - a.code.length);
  const longest = matches[0]?.code;

  return matches.find((c) => c.code === longest && c.iso === hint) ?? matches[0] ?? null;
}

/** National digits grouped for display, as the country writes them ("20 7946 0000"). */
export function formatNational(digits: string, groups: number[]): string {
  const out: string[] = [];
  let i = 0;
  for (const g of groups) {
    if (i >= digits.length) {
      break;
    }
    out.push(digits.slice(i, i + g));
    i += g;
  }
  if (i < digits.length) {
    out.push(digits.slice(i));
  }

  return out.join(" ");
}

export const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

/** What's wrong with the contact, if anything. `phone` is the full number with its code, "+44 20 7946 0000". */
export function contactErrors(c: { email: string; phone: string }, country?: string): { email?: string; phone?: string } {
  const e: { email?: string; phone?: string } = {};
  const email = c.email.trim();
  if (!email) {
    e.email = "Required";
  } else if (email.length > 100 || !EMAIL.test(email)) {
    e.email = "Not an email address";
  }
  const digits = c.phone.replace(/\D/g, "");
  const cc = phoneCountryOf(c.phone, country);
  if (!digits) {
    e.phone = "Required";
  } else if (!cc) {
    e.phone = "Pick the country code";
  } else {
    const national = digits.slice(cc.code.length);
    if (national.length < cc.min || national.length > cc.max) {
      e.phone = `${cc.name} numbers have ${cc.min === cc.max ? cc.min : `${cc.min} to ${cc.max}`} digits after +${cc.code}`;
    }
  }

  return e;
}
