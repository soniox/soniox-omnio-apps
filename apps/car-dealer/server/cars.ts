import type { CarCard } from "../shared/cars.ts";
import { type Color, colorOf } from "../shared/inventory.ts";
import { type Car, cars, findCar, photoUrl } from "./data.ts";

export const NUMBERS = [
  "price",
  "originalMsrp",
  "year",
  "mileage",
  "seats",
  "doors",
  "horsepower",
  "torqueLbFt",
  "topSpeedMph",
  "cylinders",
  "engineDisplacementL",
  "mpgCity",
  "mpgHighway",
  "mpgCombined",
  "electricRangeMiles",
  "towingCapacityLbs",
  "owners",
  "accidents",
  "serviceRecords",
  "keysIncluded",
] as const satisfies readonly (keyof Car)[];
export type NumberField = (typeof NUMBERS)[number];

const ONE_OF = [
  "bodyType",
  "segment",
  "drivetrain",
  "fuelType",
  "aspiration",
  "recommendedFuel",
  "interiorColor",
  "interiorMaterial",
  "condition",
  "titleStatus",
  "previousUse",
] as const satisfies readonly (keyof Car)[];

const CONTAINS = [
  "model",
  "trim",
  "transmission",
  "engine",
] as const satisfies readonly (keyof Car)[];

export type CarFilters = {
  [K in (typeof ONE_OF)[number]]?: NonNullable<Car[K]>[];
} & { [K in (typeof CONTAINS)[number]]?: string } & {
  make?: string[];
  color?: Color[];
  min?: Partial<Record<NumberField, number>>;
  max?: Partial<Record<NumberField, number>>;
  features?: string[];
  keywords?: string[];
  certifiedPreOwned?: boolean;
  nonSmoker?: boolean;
  hasPhoto?: boolean;
  listedSince?: string;
  servicedSince?: string;
  stockNumber?: string;
  vin?: string;
  sort?: (typeof SORTS)[number];
  limit?: number;
};

export const SORTS = [
  "best",
  "price",
  "price_high",
  "newest",
  "mileage",
  "mpg",
  "horsepower",
  "top_speed",
  "recently_listed",
] as const;

const toCard = (c: Car): CarCard => ({
  id: c.id,
  stockNumber: c.stockNumber,
  year: c.year,
  make: c.make,
  model: c.model,
  trim: c.trim,
  bodyType: c.bodyType,
  drivetrain: c.drivetrain,
  fuelType: c.fuelType,
  engine: c.engine,
  horsepower: c.horsepower,
  topSpeedMph: c.topSpeedMph,
  transmission: c.transmission,
  mileage: c.mileage,
  exteriorColor: c.exteriorColor,
  seats: c.seats,
  mpgCombined: c.mpgCombined,
  electricRangeMiles: c.electricRangeMiles,
  owners: c.owners,
  accidents: c.accidents,
  certifiedPreOwned: c.certifiedPreOwned,
  price: c.price,
  photo: photoUrl(c.photo),
});

const CONDITION = { Excellent: 1.5, "Very Good": 1, Good: 0.3, Fair: -1 };
const OWNERS = [1.5, 1.5, 0.5];

function priceAppeal(c: Car, f: CarFilters) {
  if (f.max?.price) {
    return (2 * c.price) / f.max.price;
  }
  if (f.segment?.includes("Luxury")) {
    return Math.min(3, c.price / 100_000);
  }

  return -c.price / 40_000;
}

function appeal(c: Car, f: CarFilters) {
  const age = Math.max(1, new Date().getFullYear() - c.year);
  const milesPerYear = c.mileage / age;

  return (
    (c.photo ? 2.5 : 0) +
    (c.certifiedPreOwned ? 3 : 0) +
    (c.accidents === 0 ? 2 : -2 * c.accidents) +
    (OWNERS[c.owners] ?? 0) +
    (c.titleStatus === "Clean" ? 0 : -3) +
    CONDITION[c.condition] +
    Math.max(-2, Math.min(2, (12_000 - milesPerYear) / 6_000)) +
    (c.year - 2016) * 0.25 +
    priceAppeal(c, f)
  );
}

const sorter = (f: CarFilters): ((a: Car, b: Car) => number) => {
  switch (f.sort ?? "best") {
    case "price":
      return (a, b) => a.price - b.price;
    case "price_high":
      return (a, b) => b.price - a.price;
    case "newest":
      return (a, b) => b.year - a.year || a.mileage - b.mileage;
    case "mileage":
      return (a, b) => a.mileage - b.mileage;
    case "mpg":
      return (a, b) => (b.mpgCombined ?? 0) - (a.mpgCombined ?? 0);
    case "horsepower":
      return (a, b) => b.horsepower - a.horsepower;
    case "top_speed":
      return (a, b) => b.topSpeedMph - a.topSpeedMph;
    case "recently_listed":
      return (a, b) => b.listedDate.localeCompare(a.listedDate);
    default:
      return (a, b) => appeal(b, f) - appeal(a, f);
  }
};

const available = () => cars.filter((c) => c.status === "available");

const lower = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const textOf = (c: Car) =>
  lower(
    [
      c.year,
      c.make,
      c.model,
      c.trim,
      c.bodyType,
      c.segment,
      c.epaSizeClass,
      c.engine,
      c.aspiration,
      c.transmission,
      c.drivetrain,
      c.fuelType,
      c.recommendedFuel,
      c.exteriorColor,
      colorOf(c.exteriorColor),
      `${c.interiorColor} ${c.interiorMaterial} interior`,
      c.condition,
      c.accidentDetails,
      `${c.titleStatus} title`,
      `${c.previousUse} use`,
      c.factoryWarranty,
      c.dealerWarranty,
      c.description,
      ...c.features,
    ]
      .filter((part) => part !== null && part !== undefined)
      .join(" | "),
  );

function matches(c: Car, f: CarFilters) {
  for (const key of ONE_OF) {
    const accepted = f[key] as readonly unknown[] | undefined;
    if (accepted?.length && !accepted.includes(c[key])) {
      return false;
    }
  }
  for (const key of CONTAINS) {
    const part = f[key];
    if (part && !lower(c[key]).includes(lower(part))) {
      return false;
    }
  }
  for (const key of NUMBERS) {
    const [min, max] = [f.min?.[key], f.max?.[key]];
    if (min === undefined && max === undefined) {
      continue;
    }
    const value = c[key];
    if (value === null) {
      return false;
    }
    if (
      (min !== undefined && value < min) ||
      (max !== undefined && value > max)
    ) {
      return false;
    }
  }
  if (f.make?.length && !f.make.map(lower).includes(lower(c.make))) {
    return false;
  }
  if (f.color?.length && !f.color.includes(colorOf(c.exteriorColor) as Color)) {
    return false;
  }
  if (
    f.features?.some(
      (wanted) => !c.features.some((has) => lower(has).includes(lower(wanted))),
    )
  ) {
    return false;
  }
  if (f.keywords?.length) {
    const text = textOf(c);
    if (f.keywords.some((word) => !text.includes(lower(word)))) {
      return false;
    }
  }
  if (
    f.certifiedPreOwned !== undefined &&
    c.certifiedPreOwned !== f.certifiedPreOwned
  ) {
    return false;
  }
  if (f.nonSmoker !== undefined && c.nonSmoker !== f.nonSmoker) {
    return false;
  }
  if (f.hasPhoto !== undefined && Boolean(c.photo) !== f.hasPhoto) {
    return false;
  }
  if (f.listedSince && c.listedDate < f.listedSince) {
    return false;
  }
  if (
    f.servicedSince &&
    (!c.lastServiceDate || c.lastServiceDate < f.servicedSince)
  ) {
    return false;
  }
  if (f.stockNumber && lower(c.stockNumber) !== lower(f.stockNumber)) {
    return false;
  }
  if (f.vin && lower(c.vin) !== lower(f.vin)) {
    return false;
  }

  return true;
}

export function searchCars(f: CarFilters) {
  const found = available()
    .filter((c) => matches(c, f))
    .sort(sorter(f));

  return {
    total: found.length,
    cars: found.slice(0, f.limit ?? 8).map(toCard),
  };
}

export function carCard(id: number): CarCard | undefined {
  const car = findCar(id);

  return car && toCard(car);
}

export function carDetails(id: number) {
  const car = findCar(id);
  if (!car) {
    return undefined;
  }
  const { epaVehicleId: _, epaSizeClass: __, photo: ___, ...listing } = car;

  return listing;
}

export function inventorySummary() {
  const lot = available();
  const byBody = new Map<string, number>();
  const byColor = new Map<string, number>();
  for (const c of lot) {
    byBody.set(c.bodyType, (byBody.get(c.bodyType) ?? 0) + 1);
    const color = colorOf(c.exteriorColor) ?? "Other";
    byColor.set(color, (byColor.get(color) ?? 0) + 1);
  }
  const models = [
    ...new Map(lot.map((c) => [`${c.make}|${c.model}`, c])).values(),
  ]
    .map(({ make, model }) => ({ make, model }))
    .sort(
      (a, b) => a.make.localeCompare(b.make) || a.model.localeCompare(b.model),
    );
  const prices = lot.map((c) => c.price);
  const years = lot.map((c) => c.year);

  return {
    total: lot.length,
    byBody: [...byBody]
      .map(([body, n]) => ({ body, n }))
      .sort((a, b) => b.n - a.n),
    byColor: [...byColor]
      .map(([color, n]) => ({ color, n }))
      .sort((a, b) => b.n - a.n),
    models,
    prices: {
      min: Math.min(...prices),
      max: Math.max(...prices),
      minYear: Math.min(...years),
      maxYear: Math.max(...years),
    },
  };
}
