// Jenna's instructions (prompt.md, re-read on every call so edits need no
// restart), her opening line and the recognition context: the dealership and
// every make and model on the lot.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type InteractionConfig, INSTRUCTIONS_AND_TOOLS_LIMIT, toolDefinitionChars } from "../../../shared/server/index.ts";
import { inventorySummary } from "./cars.ts";
import { omnioTools } from "./tools.ts";

const PROMPT_FILE = resolve(import.meta.dirname, "prompt.md");

export const DEALER = "Soniox Cars Palo Alto";
export const AGENT_NAME = "Jenna";
export const TIMEZONE = "America/Los_Angeles";
export const OPENING = `This is ${DEALER}, ${AGENT_NAME} speaking, how can I help?`;

/** What the tools take of Omnio's limit on the instructions and the tools together. */
const toolChars = toolDefinitionChars(omnioTools);

const thousands = (n: number) => `$${Math.round(n / 1000)}k`;

function fillTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = values[name];
    if (value === undefined) {
      throw new Error(`prompt.md: unknown placeholder {{${name}}}`);
    }

    return value;
  });
}

function makesAndModels() {
  const makes = new Map<string, string[]>();
  for (const { make, model } of inventorySummary().models) {
    makes.set(make, [...(makes.get(make) ?? []), model]);
  }

  return [...makes];
}

export function instructions(): string {
  const lot = inventorySummary();
  const text = fillTemplate(readFileSync(PROMPT_FILE, "utf8"), {
    agent: AGENT_NAME,
    dealer: DEALER,
    carCount: String(lot.total),
    minYear: String(lot.prices.minYear),
    maxYear: String(lot.prices.maxYear),
    minPrice: thousands(lot.prices.min),
    maxPrice: thousands(lot.prices.max),
    bodyTypes: lot.byBody.map((b) => `${b.body} ${b.n}`).join(", "),
    colors: lot.byColor.map((c) => `${c.color} ${c.n}`).join(", "),
    makesAndModels: makesAndModels()
      .map(([make, models]) => `${make} (${models.join(", ")})`)
      .join("; "),
  });
  if (text.length + toolChars > INSTRUCTIONS_AND_TOOLS_LIMIT) {
    throw new Error(`prompt.md: ${text.length} characters and ${toolChars} of tools, over Omnio's limit of ${INSTRUCTIONS_AND_TOOLS_LIMIT}`);
  }

  return text;
}

export function recognitionContext(): NonNullable<InteractionConfig["recognition_context"]> {
  const makes = makesAndModels();

  return {
    general: [
      { key: "domain", value: "used car dealership" },
      { key: "topic", value: "buying a used car by phone" },
      { key: "business", value: DEALER },
      { key: "salesperson", value: AGENT_NAME },
      { key: "location", value: "Palo Alto, California" },
    ],
    text: "A customer calls a used-car dealership: they describe the car they want (body type, color such as red, white or black, budget, drivetrain, seats), name makes and models, ask about mileage and history, haggle over the price, and spell out their name and email address.",
    terms: [DEALER, "El Camino Real", ...makes.flatMap(([make, models]) => [make, ...models.map((m) => `${make} ${m}`)])],
  };
}
