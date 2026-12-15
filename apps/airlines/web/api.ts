// Talking to the airline's backend. Every write and every domain read goes
// through POST /api/airlines/actions/:name, for the assistant's tools and the
// page's own buttons alike.
import type { Party } from "../shared/fares.ts";
import type { Booking, Flight, Quote, SeatMap, Snapshot } from "../shared/types.ts";
import { InteractionToolError } from "@soniox/client";

export class ApiError extends InteractionToolError {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The traveler's time zone: the airline's dates (today, how far ahead booking opens) follow their calendar. */
const ZONE = { "X-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone };

export async function post<T>(path: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/airlines${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...ZONE, ...headers },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("offline", "Can't reach the Soniox Air system. Check the connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error?.code ?? "error", data?.error?.message ?? data?.message ?? `Request failed (${res.status})`);
  }

  return data as T;
}

export const getState = () => fetch("/api/airlines/state", { headers: ZONE }).then((r) => r.json() as Promise<Snapshot>);

export interface SearchShow {
  from: Flight["from"];
  to: Flight["to"];
  date: string;
  returnDate: string | null;
  /** Travelers with a seat (adults and children). */
  passengers: number;
  party: Party;
  cabin: "economy" | "business";
  outbound: Flight[];
  return: Flight[] | null;
}

/** A route checked without a date: the search bar shows it, nothing else changes. */
export interface RouteShow {
  from: Flight["from"];
  to: Flight["to"];
  party: Party;
  cabin: "economy" | "business";
  routeOnly: true;
}

/** What each action shows on screen (its `show` part). */
export interface ShowByAction {
  airline_info: null;
  /** Only the route when it was checked without a date. */
  search_flights: SearchShow | RouteShow;
  compare_days: { from: Flight["from"]; to: Flight["to"]; cabin: "economy" | "business"; party: Party; days: { date: string; flights: number; cheapestCents: number | null; cheapestDepart: string | null }[] };
  seat_map: { map: SeatMap; cabin: "economy" | "business"; suggestions: string[][] };
  choose_seats: { flightId: string; seats: string[] };
  quote_booking: Quote;
  find_booking: Booking;
  quote_bags: Quote;
  quote_upgrade: Quote;
  quote_meal: Quote;
  rebooking_options: { booking: Booking; segmentId: string; options: Flight[] };
  quote_rebooking: Quote;
  confirm: { quoteId: string; kind: Quote["kind"]; booking: Booking; message: string };
}

export type ActionName = keyof ShowByAction;

export interface ActionReply<N extends ActionName> {
  result: { say: unknown; show: ShowByAction[N] };
  state: Snapshot;
}

/** `tap`: the traveler pressed a button on the page (not a tool call from the assistant). */
export const runAction = <N extends ActionName>(name: N, args: unknown, tap = false) =>
  post<ActionReply<N>>(`/actions/${name}`, args, tap ? { "x-airlines-tap": "1" } : {});
