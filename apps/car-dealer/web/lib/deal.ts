import type {
  AgreedDeal,
  CarResults,
  Customer,
  Financing,
  Negotiation,
  Offer,
  TestDrive,
} from "../../shared/cars.ts";
import { type LoanTerm, loanPlan } from "../../shared/financing.ts";
import { type ToolItem, type TranscriptItem, toolOutput } from "./call.ts";

export type Panel =
  | { kind: "cars"; id: string }
  | { kind: "deal" }
  | { kind: "financing" }
  | { kind: "contact" };

export interface Loan {
  id: string;
  carId: number;
  downPayment: number;
  termMonths: LoanTerm;
}

export interface Deal {
  offer?: Offer;
  agreed: boolean;
  loan?: Loan;
  financing: boolean;
  customer: Customer;
  testDrive?: TestDrive;
}

export type OpenSheet =
  | { kind: "cars"; id: string; results: CarResults }
  | { kind: "deal"; offer: Offer }
  | { kind: "financing"; offer: Offer; loan: Loan }
  | { kind: "contact"; offer: Offer };

const CARDS = new Set([
  "show_cars",
  "show_offer",
  "negotiate",
  "show_financing",
  "confirm_deal",
  "save_customer",
  "book_test_drive",
]);

export function isCard(item: TranscriptItem): item is ToolItem {
  return (
    item.kind === "tool" &&
    CARDS.has(item.name) &&
    toolOutput(item) !== undefined
  );
}

export function offerOf(item: ToolItem) {
  switch (item.name) {
    case "show_offer":
      return toolOutput<Offer>(item);
    case "negotiate":
      return toolOutput<Negotiation>(item)?.offer;
    case "confirm_deal":
      return toolOutput<AgreedDeal>(item)?.offer;
    case "show_financing":
      return toolOutput<Financing>(item)?.offer;
    default:
      return undefined;
  }
}

export function panelFor(item: ToolItem): Panel | null {
  switch (item.name) {
    case "show_cars":
      return { kind: "cars", id: item.id };
    case "show_offer":
    case "negotiate":
      return { kind: "deal" };
    case "show_financing":
      return { kind: "financing" };
    case "confirm_deal":
    case "save_customer":
      return { kind: "contact" };
    default:
      return null;
  }
}

const tools = (items: TranscriptItem[]) =>
  items.filter((item): item is ToolItem => item.kind === "tool");

export function currentDeal(items: TranscriptItem[]): Deal {
  const deal: Deal = { agreed: false, financing: false, customer: {} };
  for (const item of tools(items)) {
    const offer = offerOf(item);
    if (offer) {
      deal.offer = offer;
      deal.agreed = item.name === "confirm_deal";
      deal.financing = toolOutput<AgreedDeal>(item)?.financing !== undefined;
    }
    if (item.name === "show_financing") {
      const plan = toolOutput<Financing>(item)?.plan;
      if (plan && offer) {
        deal.loan = {
          id: item.id,
          carId: offer.car.id,
          downPayment: plan.downPayment,
          termMonths: plan.termMonths,
        };
      }
    }
    if (item.name === "save_customer") {
      deal.customer = { ...deal.customer, ...toolOutput<Customer>(item) };
    }
    if (item.name === "book_test_drive") {
      deal.testDrive = toolOutput<TestDrive>(item) ?? deal.testDrive;
    }
  }
  if (deal.loan?.carId !== deal.offer?.car.id) {
    deal.loan = undefined;
  }

  return deal;
}

export function openSheet(
  panel: Panel | null,
  deal: Deal,
  items: TranscriptItem[],
): OpenSheet | null {
  if (!panel) {
    return null;
  }
  if (panel.kind === "cars") {
    const gallery = tools(items).find((item) => item.id === panel.id);
    const results = gallery && toolOutput<CarResults>(gallery);

    return results?.cars.length
      ? { kind: "cars", id: panel.id, results }
      : null;
  }
  if (!deal.offer) {
    return null;
  }
  if (panel.kind === "deal") {
    return { kind: "deal", offer: deal.offer };
  }
  if (panel.kind === "financing" && deal.loan) {
    return { kind: "financing", offer: deal.offer, loan: deal.loan };
  }
  if (panel.kind === "contact" && deal.agreed) {
    return { kind: "contact", offer: deal.offer };
  }

  return null;
}

export const planOn = (
  offer: Offer,
  loan: Loan,
  termMonths = loan.termMonths,
) => loanPlan(offer.total, loan.downPayment, termMonths);

export type DetailField = "name" | "email";

export type TypedDetails = Partial<
  Record<DetailField, { value: string; over?: string }>
>;

export function onCard(heard: Customer, typed: TypedDetails): Customer {
  const card: Customer = { name: heard.name, email: heard.email };
  for (const field of ["name", "email"] as const) {
    const fix = typed[field];
    if (fix && fix.over === heard[field]) {
      card[field] = fix.value;
    }
  }

  return card;
}
