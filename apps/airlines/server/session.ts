import { z } from "zod";
import { city } from "../shared/format.ts";
import type { AirlineService } from "./service.ts";

// Reserve one of Omnio's 32 state names for the server-owned session.
const pageState = z.record(
  z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/).refine((name) => name !== "session"),
  z.string().refine((text) => text.trim() !== "" && Buffer.byteLength(text) <= 4000).nullable(),
).refine((state) => Object.keys(state).length <= 31);

export const sessionInput = z.strictObject({
  kind: z.enum(["assistant", "support_call", "support_answer", "support_chat"]),
  tab: z.enum(["book", "manage", "support"]).optional(),
  booking: z.string().max(12).optional(),
  timezone: z.string().max(64).optional(),
  dropped: z.boolean().optional(),
  initial_state: pageState.optional(),
});

function openBooking(service: AirlineService, sandbox: string, code: string) {
  try {
    const booking = service.booking(sandbox, code);
    return { booking_code: booking.code, last_name: booking.lastName, first_name: booking.passengers[0]?.firstName, status: booking.status };
  } catch {
    return undefined;
  }
}

function cancellation(service: AirlineService, sandbox: string, outbound: boolean) {
  const call = outbound ? service.answerCall(sandbox).call : service.call(sandbox);
  if (!call || (call.status !== "missed" && call.status !== "answered")) return undefined;
  const booking = service.booking(sandbox, call.code);
  const segment = booking.segments.find((s) => s.segmentId === call.segmentId);
  if (booking.status !== "disrupted" || segment?.status !== "cancelled") return undefined;
  const { flight } = segment;
  return {
    contact: outbound ? "airline_call" : call.status === "missed" ? "after_missed_call" : "after_answered_call",
    booking_code: booking.code,
    first_name: call.to.split(" ")[0],
    last_name: booking.lastName,
    cancelled_flight: {
      segment_id: segment.segmentId, from: city(flight.from), to: city(flight.to),
      date: flight.date, departure_local: flight.depart, reason: segment.disruption,
    },
    rebooking_fee: 0,
  };
}

/** Resolve the call once, even when a failed resume falls back to a new conversation. */
export function sessionStart(service: AirlineService, sandbox: string, input: z.infer<typeof sessionInput>) {
  const call = input.kind === "assistant" ? undefined : cancellation(service, sandbox, input.kind === "support_answer");
  const booking = !call && input.booking ? openBooking(service, sandbox, input.booking) : undefined;
  const page = input.initial_state ?? {};
  return (resuming: boolean): {
    opening: { mode: "agent" };
    initial_state: Record<string, string | null> & { session: string };
  } => ({
    // With no fixed text, Omnio opens from the current state or continues the previous turn.
    opening: { mode: "agent" },
    initial_state: {
      ...(resuming ? page : Object.fromEntries(Object.entries(page).filter(([, content]) => content !== null))),
      session: JSON.stringify({
        conversation: !resuming ? "new" : input.dropped ? "reconnected" : "resumed",
        channel: input.kind,
        cancelled_flight_call: call,
        open_booking: booking,
      }),
    },
  });
}
