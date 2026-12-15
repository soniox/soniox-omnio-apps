import { z } from "zod";
import {
  type AgreedDeal,
  type CarResults,
  type CustomerOnFile,
  type Financing,
  type Negotiation,
  priceFromOutTheDoor,
  quote,
  type TestDrive,
} from "../shared/cars.ts";
import {
  DEFAULT_TERM,
  LOAN_TERMS,
  type LoanTerm,
  loanPlan,
  suggestedDown,
} from "../shared/financing.ts";
import {
  ASPIRATIONS,
  BODY_TYPES,
  COLORS,
  CONDITIONS,
  DRIVETRAINS,
  FUEL_TYPES,
  INTERIOR_MATERIALS,
  PREVIOUS_USES,
  SEGMENTS,
  TITLE_STATUSES,
} from "../shared/inventory.ts";
import type { Tool } from "../../../shared/server/index.ts";
import { type CallState, updateCall } from "./calls.ts";
import { carCard, carDetails, type NumberField, SORTS, searchCars } from "./cars.ts";
import { features, findCar } from "./data.ts";
import { negotiate } from "./negotiation.ts";
import { paloAltoWeather, paloAltoWeatherInWords, safetyRecord } from "./public-data.ts";

/** A refusal Omnio should hear as the tool's error, such as "That car is already sold". */
export class ToolError extends Error {}

export interface CallContext {
  visitor: string;
  interactionId: string;
}

interface DealerTool {
  name: string;
  description: string;
  parameters: z.ZodObject;
  /** Runs on the server. Without it the tool runs in the browser only (screen, gallery, hang-up). */
  run?: (args: never, call: CallContext) => Promise<Record<string, unknown>>;
}

const defineTool = <S extends z.ZodObject>(tool: {
  name: string;
  description: string;
  parameters: S;
  run: (args: z.output<S>, call: CallContext) => Promise<Record<string, unknown>>;
}): DealerTool => tool;

const defineBrowserTool = (tool: { name: string; description: string; parameters: z.ZodObject }): DealerTool => tool;

const callState = <T>(call: CallContext, change: (state: CallState) => T) =>
  updateCall(call.visitor, call.interactionId, change);

const carId = z.number().int().describe("The car's id from show_cars");

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const FORECAST_DAYS = 16;

function dateOf(day: string, now = new Date()) {
  const said = day.trim().toLowerCase();
  const today = new Date(
    now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }),
  );
  today.setHours(0, 0, 0, 0);
  const weekday = WEEKDAYS.findIndex((name) => said.includes(name));
  if (said === "today") {
    return today;
  }
  if (said === "tomorrow") {
    today.setDate(today.getDate() + 1);

    return today;
  }
  if (weekday >= 0) {
    today.setDate(today.getDate() + ((weekday - today.getDay() + 7) % 7 || 7));

    return today;
  }
  const named = new Date(`${day} ${today.getFullYear()}`);
  if (Number.isNaN(named.getTime())) {
    return null;
  }
  if (named < today) {
    named.setFullYear(named.getFullYear() + 1);
  }

  return named;
}

function forecastDate(day: string) {
  const date = dateOf(day);
  if (!date) {
    throw new ToolError(`Couldn't tell which day "${day}" is`);
  }
  const ahead = (date.getTime() - Date.now()) / 86_400_000;
  if (ahead > FORECAST_DAYS - 1) {
    throw new ToolError("There's no forecast that far ahead yet");
  }

  return date.toLocaleDateString("en-CA");
}

function resolveDay(day: string) {
  const date = dateOf(day);
  if (!date) {
    return day.trim();
  }

  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

type AmountIs = "amount_off" | "car_price" | "out_the_door_total";

function offeredPrice(listPrice: number, amount?: number, amountIs?: AmountIs) {
  if (amount === undefined) {
    return 0;
  }
  if (amountIs === "amount_off") {
    return listPrice - amount;
  }
  if (amountIs === "out_the_door_total") {
    return priceFromOutTheDoor(amount);
  }

  return amount;
}

const availableCar = (id: number) => {
  const car = carCard(id);
  if (!car) {
    throw new ToolError(`No car with id ${id}`);
  }
  if (carDetails(id)?.status !== "available") {
    throw new ToolError("That car is already sold or on hold");
  }

  return car;
};

const RANGES = {
  price: "price",
  original_msrp: "originalMsrp",
  year: "year",
  mileage: "mileage",
  seats: "seats",
  doors: "doors",
  horsepower: "horsepower",
  torque: "torqueLbFt",
  top_speed_mph: "topSpeedMph",
  cylinders: "cylinders",
  engine_liters: "engineDisplacementL",
  mpg: "mpgCombined",
  mpg_city: "mpgCity",
  mpg_highway: "mpgHighway",
  electric_range: "electricRangeMiles",
  towing_lbs: "towingCapacityLbs",
  owners: "owners",
  accidents: "accidents",
  service_records: "serviceRecords",
  keys: "keysIncluded",
} as const satisfies Record<string, NumberField>;
type RangeName = keyof typeof RANGES;

const bound = z.number().optional();
const rangeParams = Object.fromEntries(
  Object.keys(RANGES).flatMap((name) => [
    [`min_${name}`, bound],
    [`max_${name}`, bound],
  ]),
) as { [K in RangeName as `min_${K}` | `max_${K}`]: typeof bound };

const anyOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z.array(z.enum(values)).optional();
const part = (example: string) =>
  z.string().optional().describe(`Part of it is enough, e.g. "${example}"`);

export const tools: DealerTool[] = [
  defineTool({
    name: "show_cars",
    description: `Search the lot and show the matches in a gallery on the customer's screen. It can filter on anything a listing says; use only what follows from what the customer told you. Numbers take min_… and max_… bounds (${Object.keys(RANGES).join(", ")}): "no accidents" is max_accidents 0, "one owner" is max_owners 1, a third row is min_seats 7. Results come best buy first (certified, clean history, low miles, newer; nearer the top of a budget; a Luxury search leads with the finest), and the gallery opens on the first car: that's the one to recommend. Sort differently only when they ask (cheapest, newest, lowest miles, best mpg, most power, fastest). Top speeds are approximate published figures: say "about" or "around" when you quote one. Call it again with new filters whenever they change their mind; the gallery reloads in front of them.`,
    parameters: z.object({
      title: z
        .string()
        .describe(
          'Short heading for the gallery, e.g. "AWD SUVs under $30,000"',
        ),
      body_types: anyOf(BODY_TYPES),
      segments: anyOf(SEGMENTS).describe(
        "The kind of car: Luxury, Performance, Off-Road, Family, Economy…",
      ),
      makes: z.array(z.string()).optional().describe('e.g. ["Toyota"]'),
      model: part("RAV4"),
      trim: part("Limited"),
      colors: anyOf(COLORS).describe(
        'Exterior color, when they ask for one ("a red car")',
      ),
      interior_colors: z
        .array(z.string())
        .optional()
        .describe("Black, Beige, Brown, Gray or Red"),
      interior_materials: anyOf(INTERIOR_MATERIALS),
      drivetrains: anyOf(DRIVETRAINS).describe(
        '"4x4" or "four wheel drive" means 4WD; include AWD too',
      ),
      fuel_types: anyOf(FUEL_TYPES),
      recommended_fuels: z
        .array(z.string())
        .optional()
        .describe("Regular, Midgrade, Premium or Electricity"),
      transmission: part("manual"),
      engine: part("V8"),
      aspirations: anyOf(ASPIRATIONS),
      features: z
        .array(z.string())
        .optional()
        .describe(
          `Equipment it must have, all of it; part of a name is enough ("sunroof", "leather", "carplay"). We list: ${features.map((f) => f.name).join(", ")}`,
        ),
      conditions: anyOf(CONDITIONS),
      title_statuses: anyOf(TITLE_STATUSES),
      previous_uses: anyOf(PREVIOUS_USES).describe(
        "How it was used before: Personal, Lease, Fleet or Rental",
      ),
      certified: z.boolean().optional().describe("Certified pre-owned"),
      non_smoker: z.boolean().optional(),
      has_photo: z.boolean().optional(),
      listed_since: z.iso
        .date()
        .optional()
        .describe("Arrived on the lot on or after this date (YYYY-MM-DD)"),
      serviced_since: z.iso
        .date()
        .optional()
        .describe("Last serviced on or after this date (YYYY-MM-DD)"),
      keywords: z
        .array(z.string())
        .optional()
        .describe(
          'Words that must all appear somewhere in the listing (description, warranty, accident notes, size class), for anything the other filters don\'t cover, e.g. ["powertrain warranty"]',
        ),
      stock_number: z.string().optional(),
      vin: z.string().optional(),
      ...rangeParams,
      sort: z.enum(SORTS).optional(),
    }),
    run: async (a) => {
      const min: Partial<Record<NumberField, number>> = {};
      const max: Partial<Record<NumberField, number>> = {};
      for (const name of Object.keys(RANGES) as RangeName[]) {
        min[RANGES[name]] = a[`min_${name}`];
        max[RANGES[name]] = a[`max_${name}`];
      }
      const { total, cars } = searchCars({
        bodyType: a.body_types,
        segment: a.segments,
        make: a.makes,
        model: a.model,
        trim: a.trim,
        color: a.colors,
        interiorColor: a.interior_colors,
        interiorMaterial: a.interior_materials,
        drivetrain: a.drivetrains,
        fuelType: a.fuel_types,
        recommendedFuel: a.recommended_fuels,
        transmission: a.transmission,
        engine: a.engine,
        aspiration: a.aspirations,
        features: a.features,
        condition: a.conditions,
        titleStatus: a.title_statuses,
        previousUse: a.previous_uses,
        certifiedPreOwned: a.certified,
        nonSmoker: a.non_smoker,
        hasPhoto: a.has_photo,
        listedSince: a.listed_since,
        servicedSince: a.serviced_since,
        keywords: a.keywords,
        stockNumber: a.stock_number,
        vin: a.vin,
        min,
        max,
        sort: a.sort,
      });
      const result: CarResults = { title: a.title, total, cars };
      if (total === 0) {
        result.note =
          "Nothing matched, so the gallery didn't open. Suggest loosening one filter.";
      } else if (total > cars.length) {
        result.note = `The gallery shows the first ${cars.length} of ${total}.`;
      }

      return { ...result };
    },
  }),

  defineTool({
    name: "get_car",
    description:
      "Everything the listing says about one car: history, accidents, warranty, equipment, description.",
    parameters: z.object({ car_id: carId }),
    run: async ({ car_id }) => {
      const car = carDetails(car_id);
      if (!car) {
        throw new ToolError(`No car with id ${car_id}`);
      }

      return car;
    },
  }),

  defineTool({
    name: "get_safety_record",
    description:
      "The car's public safety record from NHTSA, the US government's road safety agency: its crash-test star rating, the recalls issued for that model year, and how many owners filed complaints and about what. For when safety matters to them or they ask about safety, recalls or known problems. It's about the model, not this exact car.",
    parameters: z.object({ car_id: carId }),
    run: async ({ car_id }) => {
      const car = findCar(car_id);
      if (!car) {
        throw new ToolError(`No car with id ${car_id}`);
      }

      return safetyRecord(car);
    },
  }),

  defineTool({
    name: "get_weather",
    description:
      "The weather forecast in Palo Alto, where the dealership is, for a day up to two weeks ahead: sky, high and low in Fahrenheit, chance of rain. Only for when they ask about the weather. Palo Alto only.",
    parameters: z.object({
      day: z
        .string()
        .describe(
          'The day as they said it: "today", "tomorrow", "Saturday", "November 21"',
        ),
    }),
    run: async ({ day }) => paloAltoWeather(forecastDate(day)),
  }),

  defineTool({
    name: "show_offer",
    description:
      "Open the offer card for a car on the customer's screen: price, documentation fee, sales tax and the out-the-door total. Use it once they've picked a car or ask what it costs all in. It keeps any price already agreed with the manager for that car.",
    parameters: z.object({ car_id: carId }),
    run: async ({ car_id }, call) => {
      const car = availableCar(car_id);
      const agreed = callState(call, (state) => state.prices[car_id]?.price ?? car.price);

      return { ...quote(car, car.price - agreed) };
    },
  }),

  defineTool({
    name: "negotiate",
    description:
      "Ask the sales manager for a better price. Only when the price is still the problem after you've made the case for the car and offered payments: they push back on the price again, or would rather have it cheaper than pay monthly. Once per push. Pass the number they said, if they said one; without one the manager names a figure. Returns accept (their price is fine) or counter (our price instead; bestPrice true means we can't go lower), with outTheDoor: the new total with tax and fees, the number to say. The offer card updates to it, and the loan card with it. Never offer a discount without it.",
    parameters: z.object({
      car_id: carId,
      amount: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("The number they said, if any"),
      amount_is: z
        .enum(["amount_off", "car_price", "out_the_door_total"])
        .optional()
        .describe(
          'What their number means: amount_off ("a thousand less", "five hundred off"), car_price ("I\'ll pay twenty-two thousand for it"), or out_the_door_total ("twenty-four thousand all in")',
        ),
    }),
    run: async ({ car_id, amount, amount_is }, call) => {
      const car = availableCar(car_id);
      const { answer, price } = callState(call, (state) => {
        const before = state.prices[car_id];
        const rounds = (before?.rounds ?? 0) + 1;
        const answer = negotiate(car_id, offeredPrice(car.price, amount, amount_is), rounds);
        if (!answer) {
          throw new ToolError(`No price on file for car ${car_id}`);
        }
        const price = Math.min(answer.price, before?.price ?? car.price);
        state.prices[car_id] = { price, rounds };

        return { answer, price };
      });

      const card = quote(car, car.price - price);
      const result: Negotiation = {
        decision: answer.decision,
        price,
        discount: card.discount,
        bestPrice: answer.decision === "counter" && answer.bestPrice,
        outTheDoor: card.total,
        offer: card,
      };

      return { ...result };
    },
  }),

  defineTool({
    name: "show_financing",
    description:
      "Open the loan card on the customer's screen: monthly payment, down payment, rate and term for the car's out-the-door total (at the price on the table). Use it when they ask about financing, a loan or monthly payments, or say yes to paying monthly. Without a down payment or term it's our standard plan (ten percent down, 60 months); call it again to change either. The result has the plan to say (monthlyPayment, downPayment, termMonths) and the monthly payment for every term. Rates are for good credit; the final rate is set after a credit check at the dealership.",
    parameters: z.object({
      car_id: carId,
      down_payment: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe("In dollars, if they named one"),
      term_months: z
        .union(LOAN_TERMS.map((t) => z.literal(t)))
        .optional()
        .describe("36, 48, 60 or 72, if they named one"),
    }),
    run: async ({ car_id, down_payment, term_months }, call) => {
      const car = availableCar(car_id);
      const { offer, downPayment, termMonths } = callState(call, (state) => {
        const price = state.prices[car_id]?.price ?? car.price;
        const offer = quote(car, car.price - price);
        const previous = state.financing?.carId === car_id ? state.financing : undefined;
        const downPayment = down_payment ?? previous?.downPayment ?? suggestedDown(offer.total);
        const termMonths: LoanTerm = term_months ?? previous?.termMonths ?? DEFAULT_TERM;
        state.financing = { carId: car_id, downPayment, termMonths };

        return { offer, downPayment, termMonths };
      });
      const result: Financing = {
        offer,
        plan: loanPlan(offer.total, downPayment, termMonths),
        options: LOAN_TERMS.map((t) => ({
          termMonths: t,
          monthlyPayment: loanPlan(offer.total, downPayment, t).monthlyPayment,
        })),
        note: "Rates are for good credit. The final rate is set after a credit check at the dealership; the finance team does that when they come in.",
      };

      return { ...result };
    },
  }),

  defineTool({
    name: "confirm_deal",
    description:
      "The customer has agreed to the price on the offer card (the listed price, or the one the manager gave), or to having the car held for them at that price until they've driven it. Call it the moment they say yes; it locks the price and opens the contact card on their screen. Only then ask for their name and email. paying: financing if they're taking the loan on the loan card, cash otherwise.",
    parameters: z.object({
      car_id: carId,
      paying: z.enum(["cash", "financing"]).optional(),
    }),
    run: async ({ car_id, paying }, call) => {
      const car = availableCar(car_id);

      return callState(call, (state) => {
        state.agreedCar = car_id;
        const price = state.prices[car_id]?.price ?? car.price;
        const offer = quote(car, car.price - price);
        const result: AgreedDeal = { offer, outTheDoor: offer.total };
        const loan = state.financing;
        if (paying === "financing" && loan?.carId === car_id) {
          result.financing = loanPlan(offer.total, loan.downPayment, loan.termMonths);
        }

        return { ...result };
      });
    },
  }),

  defineTool({
    name: "save_customer",
    description:
      "Put the customer's details on the contact card (their screen shows them, so they can check the spelling). Only after confirm_deal. Pass everything they told you in one call; call again to add or correct something. The result has everything on file and `missing`: what is still needed (name, email). Ask for whatever is missing.",
    parameters: z.object({
      name: z.string().trim().min(1).optional().describe("Full name"),
      email: z
        .email()
        .optional()
        .describe('Written out, e.g. "alex.rivera@example.com"'),
    }),
    run: async (details, call) => {
      return callState(call, (state) => {
        if (state.agreedCar === undefined) {
          throw new ToolError("No deal yet: agree on the price first (confirm_deal), then take their details.");
        }
        state.customer = { ...state.customer, ...details };
        const { name, email } = state.customer;
        const result: CustomerOnFile = {
          ...state.customer,
          missing: [...(name ? [] : ["name" as const]), ...(email ? [] : ["email" as const])],
        };

        return { ...result };
      });
    },
  }),

  defineTool({
    name: "book_test_drive",
    description:
      "Book the customer's test drive for the car they're buying, once you have their details. We're open every day, 9 AM to 7 PM. They see it on a card when the call ends. The result has that day's weather in a word or two, for small talk, when there's a forecast.",
    parameters: z.object({
      car_id: carId,
      day: z
        .string()
        .describe(
          'The day as they said it: "today", "tomorrow", "Saturday", "November 21"',
        ),
      time: z.string().describe('The time, e.g. "10:00 AM" or "4:30 PM"'),
    }),
    run: async ({ car_id, day, time }, call) => {
      const car = availableCar(car_id);
      const result: TestDrive = { car, when: `${resolveDay(day)} at ${time}` };
      callState(call, (state) => {
        state.testDrive = result;
      });
      const weather = await (async () => paloAltoWeatherInWords(forecastDate(day)))().catch(() => undefined);

      return { ...result, weather };
    },
  }),

  defineBrowserTool({
    name: "end_call",
    description:
      'Hang up the call. Only once the customer has said they\'re done (no to "anything else I can help with?", or a goodbye), right after your warm goodbye. Never to end a quiet moment or a stalled conversation.',
    parameters: z.object({}),
  }),

  defineBrowserTool({
    name: "show_car",
    description:
      "Scroll the gallery to one of its cars, when you talk about a specific car in it. Not for the first car of a new gallery: it opens on that one.",
    parameters: z.object({ car_id: carId }),
  }),
];

function toJsonSchema(schema: z.ZodObject) {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<
    string,
    unknown
  >;

  return json;
}

/** Every tool as a Omnio `function` tool. The browser runs each call, the server-side ones through runTool. */
export const omnioTools: Tool[] = tools.map((tool) => ({
  type: "function",
  name: tool.name,
  description: tool.description,
  parameters: toJsonSchema(tool.parameters),
}));

/** Validate the arguments with the tool's schema and run it on the server. */
export async function runTool(name: string, args: unknown, call: CallContext): Promise<Record<string, unknown>> {
  const tool = tools.find((t) => t.name === name);
  if (!tool?.run) {
    throw new ToolError(`There is no server tool called ${name}`);
  }
  const parsed = tool.parameters.safeParse(args ?? {});
  if (!parsed.success) {
    throw new ToolError(`Invalid arguments: ${z.prettifyError(parsed.error)}`);
  }

  return (tool.run as (a: unknown, c: CallContext) => Promise<Record<string, unknown>>)(parsed.data, call);
}
