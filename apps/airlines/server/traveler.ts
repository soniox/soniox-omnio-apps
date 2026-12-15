// Traveler details and the booking contact, checked with the same rules the
// form shows (shared/traveler-rules.ts), so neither the assistant nor the form can book
// with an impossible birth date, an expired passport or a broken phone number.
// Messages are written to be read out.
import { contactErrors, type FieldKey, type TravelerFields, travelerErrors, type TripContext } from "../shared/traveler-rules.ts";
import type { Contact, DocType, Gender, PaxType, TravelDocument, TravelerDetails } from "../shared/types.ts";
import { DomainError } from "./service.ts";

export interface TravelerInput {
  gender?: string | null;
  birthDate?: string | null;
  nationality?: string | null;
  document?: { type?: string | null; number?: string | null; country?: string | null; expiry?: string | null } | null;
  frequentFlyer?: string | null;
}

const FIELD_WORDS: Record<FieldKey, string> = {
  firstName: "first name",
  lastName: "last name",
  gender: "gender",
  birthDate: "date of birth",
  nationality: "nationality",
  docType: "document type",
  docNumber: "document number",
  docCountry: "document's issuing country",
  docExpiry: "document expiry",
  frequentFlyer: "frequent flyer number",
};
const ORDER = Object.keys(FIELD_WORDS) as FieldKey[];

/** Why a field is wrong, as an error code the tests and the screen can tell apart. */
function codeFor(field: FieldKey, message: string): string {
  if (field === "birthDate" && /Makes|turns 2/.test(message)) {
    return "traveler_age";
  }
  if (field === "docExpiry" && /expire/i.test(message)) {
    return "document_expires";
  }

  return ["nationality", "docType", "docNumber", "docCountry", "docExpiry"].includes(field) ? "traveler_document" : "traveler_details";
}

/** A traveler's details, checked against their type and the trip; throws with every problem listed. */
export function checkTraveler(who: string, type: PaxType, input: TravelerInput, trip: TripContext): TravelerDetails {
  const fields: TravelerFields = {
    type,
    firstName: who,
    lastName: who,
    gender: (input.gender ?? "").trim().toLowerCase(),
    birthDate: (input.birthDate ?? "").trim(),
    nationality: (input.nationality ?? "").trim().replace(/\s+/g, " "),
    docType: (input.document?.type ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_"),
    docNumber: (input.document?.number ?? "").replace(/[\s-]/g, "").toUpperCase(),
    docCountry: (input.document?.country ?? "").trim().replace(/\s+/g, " "),
    docExpiry: (input.document?.expiry ?? "").trim(),
    frequentFlyer: (input.frequentFlyer ?? "").replace(/[\s-]/g, "").toUpperCase(),
  };
  const errors = travelerErrors(who.split(" ")[0], fields, trip);
  const wrong = ORDER.filter((f) => errors[f] && f !== "firstName" && f !== "lastName");
  if (wrong.length) {
    const first = wrong[0];
    throw new DomainError(
      codeFor(first, errors[first]!),
      `${who}: ${wrong.map((f) => `${FIELD_WORDS[f]}: ${errors[f] === "Required" ? "still needed" : errors[f]}`).join("; ")}.`,
      400,
    );
  }
  const document: TravelDocument | null = fields.docNumber
    ? { type: fields.docType as DocType, number: fields.docNumber, country: fields.docCountry, expiry: fields.docExpiry }
    : null;

  return {
    gender: fields.gender as Gender,
    birthDate: fields.birthDate,
    nationality: fields.nationality || null,
    document,
    frequentFlyer: fields.frequentFlyer || null,
  };
}

/** The booking's contact: an email and a phone number with its country code. */
export function checkContact(input: { email?: string | null; phone?: string | null } | null | undefined): Contact {
  const c = { email: (input?.email ?? "").trim(), phone: (input?.phone ?? "").trim() };
  const e = contactErrors(c);
  const wrong = (["email", "phone"] as const).filter((f) => e[f]);
  if (wrong.length) {
    throw new DomainError(
      "contact",
      `The booking's contact: ${wrong.map((f) => `${f === "email" ? "email" : "phone"}: ${e[f] === "Required" ? "still needed" : e[f]}`).join("; ")}.`,
      400,
    );
  }

  return { email: c.email.toLowerCase(), phone: `+${c.phone.replace(/\D/g, "")}` };
}
