import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  ASPIRATIONS,
  BODY_TYPES,
  CONDITIONS,
  colorOf,
  DRIVETRAINS,
  FEATURE_CATEGORIES,
  FUEL_TYPES,
  INTERIOR_MATERIALS,
  LISTING_STATUSES,
  PREVIOUS_USES,
  SEGMENTS,
  TITLE_STATUSES,
} from "../shared/inventory.ts";

const DATA_DIR = resolve(import.meta.dirname, "../data");

export function loadData<T extends z.ZodType>(file: string, schema: T) {
  const raw: unknown = JSON.parse(
    readFileSync(resolve(DATA_DIR, file), "utf8"),
  );

  return z.array(schema).parse(raw);
}

const isoDate = z.iso.date();

export const carSchema = z.strictObject({
  id: z.int().positive(),
  stockNumber: z.string().min(1),
  vin: z.string().length(17),
  status: z.enum(LISTING_STATUSES),

  year: z.int(),
  make: z.string().min(1),
  model: z.string().min(1),
  trim: z.string().min(1),
  bodyType: z.enum(BODY_TYPES),
  segment: z.enum(SEGMENTS),
  epaSizeClass: z.string().min(1),
  epaVehicleId: z.int(),

  engine: z.string().min(1),
  engineDisplacementL: z.number().nullable(),
  cylinders: z.int().nullable(),
  aspiration: z.enum(ASPIRATIONS).nullable(),
  horsepower: z.int(),
  torqueLbFt: z.int().nullable(),
  topSpeedMph: z.int().positive(),
  transmission: z.string().min(1),
  drivetrain: z.enum(DRIVETRAINS),
  fuelType: z.enum(FUEL_TYPES),
  recommendedFuel: z.string().nullable(),
  mpgCity: z.int().nullable(),
  mpgHighway: z.int().nullable(),
  mpgCombined: z.int().nullable(),
  electricRangeMiles: z.int().nullable(),

  doors: z.int(),
  seats: z.int(),
  towingCapacityLbs: z.int().nullable(),

  mileage: z.int().nonnegative(),
  exteriorColor: z.string().refine((paint) => colorOf(paint) !== undefined, {
    error: "Paint name missing from PAINTS in shared/inventory.ts",
  }),
  interiorColor: z.string().min(1),
  interiorMaterial: z.enum(INTERIOR_MATERIALS),
  condition: z.enum(CONDITIONS),

  owners: z.int(),
  accidents: z.int(),
  accidentDetails: z.string().nullable(),
  titleStatus: z.enum(TITLE_STATUSES),
  previousUse: z.enum(PREVIOUS_USES),
  serviceRecords: z.int(),
  lastServiceDate: isoDate.nullable(),
  nonSmoker: z.boolean(),
  keysIncluded: z.int(),

  price: z.int().positive(),
  originalMsrp: z.int().positive(),
  certifiedPreOwned: z.boolean(),
  factoryWarranty: z.string().min(1),
  dealerWarranty: z.string().min(1),

  listedDate: isoDate,
  description: z.string().min(1),
  photo: z.string().startsWith("/images/cars/").nullable(),
  features: z.array(z.string().min(1)),
});
export type Car = z.infer<typeof carSchema>;

export const featureSchema = z.strictObject({
  name: z.string().min(1),
  category: z.enum(FEATURE_CATEGORIES),
});

export const cars = loadData("cars.json", carSchema);
export const features = loadData("features.json", featureSchema);

export const PHOTOS_URL = "/api/car-dealer/images/";

export const photoUrl = (photo: string | null) => photo && PHOTOS_URL + photo.slice("/images/".length);

const byId = new Map(cars.map((c) => [c.id, c]));
export const findCar = (id: number) => byId.get(id);
