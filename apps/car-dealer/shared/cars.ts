import type { LoanPlan, LoanTerm } from "./financing.ts";
import type { BodyType, Drivetrain, FuelType } from "./inventory.ts";

export interface CarCard {
  id: number;
  stockNumber: string;
  year: number;
  make: string;
  model: string;
  trim: string;
  bodyType: BodyType;
  drivetrain: Drivetrain;
  fuelType: FuelType;
  engine: string;
  horsepower: number;
  topSpeedMph: number;
  transmission: string;
  mileage: number;
  exteriorColor: string;
  seats: number;
  mpgCombined: number | null;
  electricRangeMiles: number | null;
  owners: number;
  accidents: number;
  certifiedPreOwned: boolean;
  price: number;
  photo: string | null;
}

export interface CarResults {
  title: string;
  total: number;
  cars: CarCard[];
  note?: string;
}

export interface Offer {
  car: CarCard;
  listPrice: number;
  discount: number;
  docFee: number;
  taxRate: number;
  tax: number;
  total: number;
}

export interface Negotiation {
  decision: "accept" | "counter";
  price: number;
  discount: number;
  bestPrice?: boolean;
  outTheDoor: number;
  offer: Offer;
}

export interface Financing {
  offer: Offer;
  plan: LoanPlan;
  options: { termMonths: LoanTerm; monthlyPayment: number }[];
  note: string;
}

export interface AgreedDeal {
  offer: Offer;
  outTheDoor: number;
  financing?: LoanPlan;
}

export interface TestDrive {
  car: CarCard;
  when: string;
}

export interface Customer {
  name?: string;
  email?: string;
}

export interface CustomerOnFile extends Customer {
  missing: ("name" | "email")[];
}

export const DOC_FEE = 85;
export const TAX_RATE = 0.09125;

export const priceFromOutTheDoor = (total: number) =>
  Math.round(total / (1 + TAX_RATE)) - DOC_FEE;

export function quote(car: CarCard, discount = 0): Offer {
  const taxable = car.price - discount + DOC_FEE;
  const tax = Math.round(taxable * TAX_RATE);

  return {
    car,
    listPrice: car.price,
    discount,
    docFee: DOC_FEE,
    taxRate: TAX_RATE,
    tax,
    total: taxable + tax,
  };
}
