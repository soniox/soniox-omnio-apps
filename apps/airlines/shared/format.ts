// Formatting shared by the server (quote lines, tool results) and the page, so
// what the agent says and what the screen shows read the same.
import { AIRPORT } from "../fixtures/airports.ts";
import type { AirportCode, Flight, Meal } from "./types.ts";

export function money(cents: number): string {
  const sign = cents < 0 ? "−" : "";
  const abs = Math.abs(cents);
  const dollars = abs / 100;

  return `${sign}$${dollars.toLocaleString("en-US", { minimumFractionDigits: abs % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "Fri 27 Nov" */
export function shortDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);

  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Friday, November 27" */
export function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);

  return `${WEEKDAYS_LONG[d.getUTCDay()]}, ${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;

  return h ? `${h}h${m ? ` ${String(m).padStart(2, "0")}m` : ""}` : `${m}m`;
}

export const city = (code: AirportCode) => AIRPORT[code]?.city ?? code;

/** "SX120 London → New York, Fri 27 Nov, 07:40 → 09:55" */
export function flightLine(f: Flight): string {
  const nextDay = f.arriveDate !== f.date ? ` (${shortDate(f.arriveDate)})` : "";

  return `${f.number} ${city(f.from)} → ${city(f.to)}, ${shortDate(f.date)}, ${f.depart} → ${f.arrive}${nextDay}`;
}

export const MEAL_LABEL: Record<Meal, string> = {
  standard: "Standard",
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  halal: "Halal",
  kosher: "Kosher",
  gluten_free: "Gluten free",
  child: "Child meal",
};

export const cabinLabel = (cabin: string) => (cabin === "business" ? "Business" : "Economy");

/** "15:45" → "3:45 PM": what the assistant reads out (it misreads 24-hour times). */
export function clock12(time: string): string {
  const [h, m] = time.split(":").map(Number);

  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Every HH:MM in a line, in 12-hour time. */
export const say12 = (text: string) => text.replace(/\b([01]\d|2[0-3]):([0-5]\d)\b/g, (t) => clock12(t));
