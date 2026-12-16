import { InteractionToolError } from "@soniox/client";
import type { ScreenToolArgs } from "../server/tools/index.ts";
import { latinScript, phoneCountryOf } from "../shared/traveler-rules.ts";
import { openSection } from "./app-state.ts";
import { BLANK_TRAVELER, formErrors, international, missingDetails, nextSection, type Screen, type Traveler } from "./screen.ts";

// A draft for the traveler to check, not a claim about their passport.
const RUSSIAN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ъ: "ie", ы: "y", ь: "", э: "e", ю: "iu", я: "ia",
};

function latinName(raw: string): string {
  if (!/^[а-яё' -]+$/iu.test(raw)) return raw;
  return raw.replace(/[а-яё]+/giu, (word) => {
    const latin = Array.from(word.toLowerCase(), (letter) => RUSSIAN[letter]).join("");
    return latin.charAt(0).toUpperCase() + latin.slice(1);
  });
}

/** Distinguish a spelling correction from overwriting another traveler's slot. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

function openForm(s: Screen): Screen {
  if (s.booked || !s.search || !s.selection.outbound || (s.search.return && !s.selection.return)) {
    throw new InteractionToolError("Select flights for a new booking first. This form cannot change a confirmed booking.");
  }
  return {
    ...s, tab: "book", bookView: "trip", namesBy: { who: "assistant", at: Date.now() },
    quote: s.quote?.kind === "booking" ? null : s.quote,
  };
}

export function enterTravelers(s: Screen, args: ScreenToolArgs["enter_travelers"]) {
  const next = openForm(s);
  const names = [...s.names];
  const updated = new Set<number>();
  const rejected: string[] = [];
  let transliterated = false;
  const put = (v: string | undefined, old: string) => v === undefined ? old : v.trim();
  for (const t of args.travelers ?? []) {
    const i = t.traveler - 1;
    if (!names[i] || updated.has(i)) {
      throw new InteractionToolError(`Use one entry per traveler, numbered 1 to ${names.length}. Nothing was written.`);
    }
    updated.add(i);
    const old: Traveler = t.replace_person ? { ...BLANK_TRAVELER, type: names[i].type } : names[i];
    const name = (raw: string | undefined, current: string) => {
      if (raw === undefined) return current;
      const value = latinName(raw.trim());
      if (!value || !latinScript(value)) {
        throw new InteractionToolError("Nothing was written. Propose a Latin spelling for the name and check it against the document.");
      }
      if (value !== raw.trim()) transliterated = true;
      if (current && latinScript(current) && distance(value.toLowerCase(), current.toLowerCase()) > 2) {
        throw new InteractionToolError(`Traveler ${t.traveler} is already ${old.firstName} ${old.lastName}. Nothing was written. Use a free slot for a new traveler, edit_traveler_field for a correction, or replace_person only for a different person.`);
      }
      return value;
    };
    names[i] = {
      ...old,
      firstName: name(t.first_name, old.firstName),
      lastName: name(t.last_name, old.lastName),
      gender: t.gender ?? old.gender,
      birthDate: put(t.date_of_birth, old.birthDate),
      nationality: put(t.nationality, old.nationality),
      docType: t.document?.type ?? old.docType,
      docNumber: put(t.document?.number, old.docNumber),
      docCountry: put(t.document?.country, old.docCountry),
      docExpiry: put(t.document?.expiry, old.docExpiry),
      frequentFlyer: put(t.frequent_flyer, old.frequentFlyer),
    };
  }
  next.names = names;
  const phone = put(args.contact?.phone, s.contact.phone);
  next.contact = {
    email: put(args.contact?.email, s.contact.email), phone,
    phoneCountry: args.contact?.phone === undefined ? s.contact.phoneCountry : phoneCountryOf(phone, s.contact.phoneCountry)?.iso ?? "",
  };
  const errors = formErrors(next, next.today);
  for (const t of args.travelers ?? []) {
    const i = t.traveler - 1;
    for (const field of ["birthDate", "docExpiry"] as const) {
      const error = errors.travelers[i][field];
      if (error && names[i][field] && (t.replace_person || names[i][field] !== s.names[i][field])) {
        rejected.push(`Traveler ${t.traveler} ${field === "birthDate" ? "birth date" : "document expiry"}: ${error}`);
        names[i][field] = t.replace_person ? "" : s.names[i][field];
      }
    }
  }
  next.formTab = nextSection(next, next.today);
  const missing = missingDetails(next, next.today);
  return {
    next,
    say: {
      open_section: openSection(next),
      travelers: Array.from(updated, (i) => ({
        traveler: i + 1, first_name: names[i].firstName, last_name: names[i].lastName,
        gender: names[i].gender, date_of_birth: names[i].birthDate, nationality: names[i].nationality,
      })),
      ...(args.contact ? { contact: { email: next.contact.email, phone: next.contact.phone } } : {}),
      ...(transliterated ? { check_spelling: "Suggested Latin spelling on screen. Ask them to check it against their document, not to spell it out." } : {}),
      ...(rejected.length ? { not_written: rejected } : {}),
      ...(international(next) ? {} : { nationality: "Optional on this domestic trip. Record it if offered." }),
      still_needed: missing,
      next: rejected.length ? "Explain the rejected date and ask for the correction."
        : missing.length ? "Check any suggested spelling, then ask for the first missing detail."
        : "Required fields complete. Stay here and ask them to check the names and contact before continuing to extras. Wait for agreement or a correction.",
    },
  };
}

const FIELD_KEY = {
  first_name: "firstName", last_name: "lastName", nationality: "nationality",
  document_number: "docNumber", document_country: "docCountry", frequent_flyer: "frequentFlyer",
} as const;

export function editTravelerField(s: Screen, args: ScreenToolArgs["edit_traveler_field"]) {
  const next = openForm(s);
  const i = args.traveler - 1;
  const key = FIELD_KEY[args.field];
  if (!s.names[i] || !key) throw new InteractionToolError("Check the traveler and field on the form. Nothing was changed.");
  const before = s.names[i][key];
  const text = before.toLowerCase();
  const find = args.find.toLowerCase();
  const at = args.position === undefined ? text.indexOf(find) : args.position - 1;
  const target = `traveler ${args.traveler}'s ${args.field.replace("_", " ")} "${before}"`;
  if (!find || at < 0 || !text.startsWith(find, at)) {
    throw new InteractionToolError(`No such match in ${target}. Nothing was changed. Check the requested letters and position against this value.`);
  }
  if (args.position === undefined && text.indexOf(find, at + 1) >= 0) {
    throw new InteractionToolError(`Multiple matches in ${target}. Nothing was changed. Supply the position, counting from 1.`);
  }
  const old = before.slice(at, at + find.length);
  let put = args.replace_with;
  if (put && old[0] !== old[0].toUpperCase()) put = put.toLowerCase();
  else if (put && old[0] !== old[0].toLowerCase()) put = put[0].toUpperCase() + put.slice(1);
  const now = (before.slice(0, at) + put + before.slice(at + find.length)).trim();
  next.names = s.names.map((n, j) => j === i ? { ...n, [key]: now } : n);
  next.formTab = i;
  const error = formErrors(next, next.today).travelers[i][key];
  if (!now || error) throw new InteractionToolError(`Nothing was changed in ${target}. ${error ?? "The field would be empty."}`);
  return {
    next,
    say: {
      traveler: args.traveler, field: args.field, before, now, position: at + 1, replaced: old, replacement: put,
      still_needed: missingDetails(next, next.today),
      next: "Confirm just the change, not the whole spelling. The updated value is on screen.",
    },
  };
}
