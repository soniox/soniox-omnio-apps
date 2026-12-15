// Who's traveling and what they pay, shared by the server (quotes, tool
// results) and the page (cards, totals), so the screen and the agents agree.
import type { Cabin, Flight, PaxType } from "./types.ts";

/** A child (2–11) pays this share of the adult fare. */
export const CHILD_FARE_SHARE = 0.75;
/** An infant (under 2, on an adult's lap) pays this flat fee per flight. */
export const INFANT_FEE_CENTS = 5000;

export interface Party {
  adults: number;
  children: number;
  infants: number;
}

export const seatedCount = (p: Party) => p.adults + p.children;
export const partySize = (p: Party) => p.adults + p.children + p.infants;

export function fareFor(f: Flight, cabin: Cabin, type: PaxType): number {
  if (type === "infant") {
    return INFANT_FEE_CENTS;
  }
  const adult = f.fares[cabin];

  return type === "child" ? Math.round((adult * CHILD_FARE_SHARE) / 100) * 100 : adult;
}

/** What the whole party pays for one flight. */
export function partyFare(f: Flight, cabin: Cabin, p: Party): number {
  return fareFor(f, cabin, "adult") * p.adults + fareFor(f, cabin, "child") * p.children + fareFor(f, cabin, "infant") * p.infants;
}

/** "2 adults, 1 child, 1 infant" */
export function partyLabel(p: Party): string {
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null);

  return [part(p.adults, "adult", "adults"), part(p.children, "child", "children"), part(p.infants, "infant", "infants")].filter(Boolean).join(", ");
}

/** The party's types in order: adults, then children, then infants. */
export const partyTypes = (p: Party): PaxType[] => [
  ...Array<PaxType>(p.adults).fill("adult"),
  ...Array<PaxType>(p.children).fill("child"),
  ...Array<PaxType>(p.infants).fill("infant"),
];

export const PAX_LABEL: Record<PaxType, string> = { adult: "Adult", child: "Child (2–11)", infant: "Infant (under 2, on lap)" };
