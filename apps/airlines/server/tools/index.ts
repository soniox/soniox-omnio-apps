// Every tool the agents can call, one file each in this folder. A tool's file is
// the single source of what Omnio sees: its name, its description (markdown)
// and its input (zod), plus, for a domain action, what it runs.
//   ACTIONS       run on the server: POST /actions/:name accepts only these, with
//                 the same schemas, so the API and the tools can't drift apart.
//                 Each answers with `say` (for the agent) and `show` (for the screen).
//   SCREEN_TOOLS  handled in the browser (web/index.tsx): they change what's on
//                 screen, or end the session.
// Demo controls are not here: they are never model-callable.
import { z } from "zod";
import airline_info from "./airline_info.ts";
import choose_seats from "./choose_seats.ts";
import compare_days from "./compare_days.ts";
import confirm from "./confirm.ts";
import edit_traveler_field from "./edit_traveler_field.ts";
import end_call from "./end_call.ts";
import enter_travelers from "./enter_travelers.ts";
import find_booking from "./find_booking.ts";
import type { Action, ScreenTool } from "./kit.ts";
import quote_bags from "./quote_bags.ts";
import quote_booking from "./quote_booking.ts";
import quote_meal from "./quote_meal.ts";
import quote_rebooking from "./quote_rebooking.ts";
import quote_upgrade from "./quote_upgrade.ts";
import rebooking_options from "./rebooking_options.ts";
import search_flights from "./search_flights.ts";
import seat_map from "./seat_map.ts";
import select_flights from "./select_flights.ts";
import set_extras from "./set_extras.ts";
import show_booking_step from "./show_booking_step.ts";
import show_tab from "./show_tab.ts";

const byName = <T extends { name: string }>(list: T[]) => Object.fromEntries(list.map((t) => [t.name, t])) as Record<string, T>;

export const ACTIONS: Record<string, Action> = byName([
  airline_info,
  search_flights,
  compare_days,
  seat_map,
  choose_seats,
  quote_booking,
  find_booking,
  quote_bags,
  quote_upgrade,
  quote_meal,
  rebooking_options,
  quote_rebooking,
  confirm,
]);

const SCREEN_TOOL_LIST = [select_flights, enter_travelers, set_extras, show_booking_step, edit_traveler_field, show_tab, end_call];
export const SCREEN_TOOLS: Record<string, ScreenTool> = byName<ScreenTool>(SCREEN_TOOL_LIST);

/**
 * The arguments of each screen tool, as the browser's handlers receive them: the input of its
 * zod schema. The browser imports this type only, so neither zod nor the server code reaches it.
 */
export type ScreenToolArgs = { [T in (typeof SCREEN_TOOL_LIST)[number] as T["name"]]: z.input<T["input"]> };

export function toJsonSchema(schema: z.ZodObject) {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;

  return json;
}

export { type Action, type ActionResult, bookingSay, REVIEW_MIN_MS, type ScreenTool } from "./kit.ts";
