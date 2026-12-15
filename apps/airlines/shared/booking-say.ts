// A booking as the agents read it: travelers and flights with the ids the
// change tools take, and what can be done with it. Shared by find_booking's
// result (server) and the `booking` app state (web).
import { cabinLabel, flightLine, MEAL_LABEL, money, say12 } from "./format.ts";
import { type Booking, MAX_BAGS } from "./types.ts";

export function bookingSay(b: Booking) {
  return {
    booking_code: b.code,
    status: b.status,
    passengers: b.passengers.map((p) => ({
      type: p.type === "adult" ? "adult" : p.type === "child" ? "child (2-11)" : "infant (on a lap, no seat)",
      passenger_id: p.paxId,
      name: `${p.firstName} ${p.lastName}`,
      checked_bags: p.bags,
      meal: MEAL_LABEL[p.meal],
    })),
    flights: b.segments
      .filter((s) => s.status !== "replaced")
      .map((s) => ({
        segment_id: s.segmentId,
        direction: s.direction,
        flight: say12(flightLine(s.flight)),
        cabin: cabinLabel(s.cabin),
        seats: b.passengers.map((p) => `${p.firstName} ${s.seats[p.paxId] ?? (p.type === "infant" ? "on a lap" : "none")}`).join(", "),
        status: s.status === "cancelled" ? `CANCELLED (${s.disruption ?? "operational reasons"})` : s.status,
      })),
    total_paid: money(b.totalPaidCents),
    what_can_be_done: possibleActions(b),
  };
}

/**
 * What the traveler can do with this booking right now, and why not the rest,
 * so the agent offers only what works (the rules stay in the service).
 */
function possibleActions(b: Booking): string[] {
  if (b.status === "flown") {
    return ["Nothing: this trip has been flown."];
  }
  const out: string[] = [];
  const active = b.segments.filter((s) => s.status === "confirmed");
  for (const s of b.segments.filter((x) => x.status === "cancelled")) {
    out.push(`${s.flight.number} (${s.segmentId}) is cancelled: rebook it for free with rebooking_options.`);
  }
  if (active.length) {
    for (const s of active) {
      out.push(
        s.cabin === "economy"
          ? `${s.flight.number} (${s.segmentId}): upgrade to Business with quote_upgrade.`
          : `${s.flight.number} (${s.segmentId}): already Business, no upgrade.`,
      );
    }
    out.push(`Checked bags: 0 to ${MAX_BAGS} per traveler with quote_bags.`, "Meal per traveler with quote_meal (free).");
  }
  out.push("Nothing else (no date, name or seat changes, no cancellations) in this app.");

  return out;
}
