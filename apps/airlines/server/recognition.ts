// What Omnio should expect to hear: the domain, not the data. A real
// airline has thousands of airports, cities and travelers, and no list of them
// fits, so none is given: only the brand, the agents' names, the airline's own
// vocabulary (cabins, meals, bags) and how codes, flight numbers and seats
// sound. Fixed per agent; an interaction keeps the context it was created with.
import type { RecognitionContext } from "../../../shared/protocol.ts";
import { PERSONA } from "../shared/personas.ts";
import type { AgentSpec } from "./agents/index.ts";

/** The API's limit for the whole context, in characters. */
export const RECOGNITION_LIMIT = 10_000;

export function recognitionContext(agent: AgentSpec["id"]): RecognitionContext {
  const support = agent === "support-agent";

  return {
    general: [
      { key: "domain", value: support ? "airline customer support" : "airline flight booking and booking management" },
      { key: "airline", value: "Soniox Air" },
      { key: "agent", value: PERSONA[agent] },
    ],
    text: [
      support
        ? "A traveler talks to the airline's support about an existing booking: checked bags, an upgrade, a special meal, or rebooking a cancelled flight. They give their booking code and last name."
        : "A traveler talks to the airline's assistant: searching flights between cities, picking flights and seats, entering traveler details (names, date of birth, passport or ID number, nationality, email, phone), then managing a booking: checked bags, upgrade, meal.",
      'Booking codes are six letters and digits, often spelled out one by one, like "K 7 M 2 Q X". Flight numbers are two letters and digits, like "SX 1204". Seats are a row and a letter, like "14C". Airports are named by city, airport name or three-letter code.',
    ].join("\n"),
    terms: [
      "Soniox Air",
      PERSONA.assistant,
      PERSONA["support-agent"],
      "Economy",
      "Business",
      "nonstop",
      "layover",
      "checked bag",
      "carry-on",
      "upgrade",
      "rebooking",
      "travel insurance",
      "window seat",
      "aisle seat",
      "vegetarian",
      "vegan",
      "halal",
      "kosher",
      "gluten-free",
      "child meal",
    ],
  };
}
