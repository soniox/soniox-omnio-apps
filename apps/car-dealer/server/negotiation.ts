import { z } from "zod";
import { ACQUISITION_SOURCES } from "../shared/inventory.ts";
import { findCar, loadData } from "./data.ts";

const dealerCost = z.strictObject({
  stockNumber: z.string().min(1),
  acquiredFrom: z.enum(ACQUISITION_SOURCES),
  acquisitionCost: z.int().positive(),
  reconditioningCost: z.int().nonnegative(),
  minPrice: z.int().positive(),
});

const floors = new Map(
  loadData("dealer-costs.json", dealerCost).map((c) => [
    c.stockNumber,
    c.minPrice,
  ]),
);

export type Decision =
  | { decision: "accept"; price: number }
  | { decision: "counter"; price: number; bestPrice: boolean };

const LADDER = [0.6, 0.35, 0.15, 0];

const roundUp = (n: number, to = 50) => Math.ceil(n / to) * to;

export function negotiate(
  carId: number,
  offered: number,
  round: number,
): Decision | undefined {
  const car = findCar(carId);
  const floor = car && floors.get(car.stockNumber);
  if (!car || floor === undefined) {
    return undefined;
  }

  const { price } = car;
  const keep = LADDER[Math.min(Math.max(round, 1), LADDER.length) - 1] ?? 0;
  const counter =
    keep === 0
      ? floor
      : Math.min(price, roundUp(floor + (price - floor) * keep));
  if (offered >= price) {
    return { decision: "accept", price };
  }
  if (offered >= counter) {
    return { decision: "accept", price: offered };
  }

  return { decision: "counter", price: counter, bestPrice: counter === floor };
}
