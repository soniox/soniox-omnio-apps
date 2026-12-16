import { InteractionToolError } from "@soniox/client";
import type { ScreenToolArgs } from "../server/tools/index.ts";
import { bookStep, extrasState, openSection, selectedState } from "./app-state.ts";
import { available, missingDetails, type Screen } from "./screen.ts";

/** The backend knows availability; only the browser knows which draft choices survived. */
export function searchFeedback(previous: Screen, next: Screen, result: unknown) {
  return {
    ...(result as object),
    now_on_screen: bookStep(next),
    ...(previous.selection.outbound && !previous.booked ? {
      retained_selection: selectedState(next),
      extras: extrasState(next),
      seats_cleared: Object.keys(previous.seats).length > 0,
      ...(next.bookView === "trip" ? {
        open_section: openSection(next),
        still_needed: missingDetails(next, next.today),
        next: "The chosen flights still fit. Continue the form without picking again. If insurance is on, it now covers the whole party at the per-traveler price.",
      } : { next: "Only retained flights are selected. Offer alternatives for any unavailable choice." }),
    } : {}),
  };
}

export function selectFlights(s: Screen, args: ScreenToolArgs["select_flights"]) {
  if (!s.search || s.booked) throw new InteractionToolError("Search for a new trip first.");
  const selection = {
    outbound: args.outbound_flight_id ?? s.selection.outbound,
    return: args.return_flight_id ?? s.selection.return,
  };
  if (!selection.outbound) throw new InteractionToolError("Select the traveler's outbound choice first.");
  for (const leg of ["outbound", "return"] as const) {
    if (selection[leg] !== null && !available(s.search, leg, selection[leg])) {
      throw new InteractionToolError(`That ${leg} flight isn't available for this party. Use a bookable option from the latest search.`);
    }
  }
  const complete = !s.search.return || Boolean(selection.return);
  const chosen = [selection.outbound, selection.return];
  const next: Screen = {
    ...s, tab: "book", selection,
    bookView: complete ? "trip" : "results",
    leg: complete ? "outbound" : "return",
    seats: Object.fromEntries(Object.entries(s.seats).filter(([id]) => chosen.includes(id))),
    seatMap: s.seatMap && chosen.includes(s.seatMap.map.flightId) ? s.seatMap : null,
    quote: s.quote?.kind === "booking" ? null : s.quote,
  };
  return {
    next,
    say: {
      selected_on_screen: selectedState(next),
      now_on_screen: bookStep(next),
      ...(complete ? { open_section: openSection(next), still_needed: missingDetails(next, next.today) }
        : { next: "Select the return if already specified; otherwise ask which one." }),
    },
  };
}
