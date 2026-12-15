export const LISTING_STATUSES = ["available", "pending", "sold"] as const;

export const BODY_TYPES = [
  "Sedan",
  "SUV",
  "Pickup Truck",
  "Coupe",
  "Convertible",
  "Hatchback",
  "Wagon",
  "Minivan",
] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const SEGMENTS = [
  "Economy",
  "Mainstream",
  "Family",
  "Luxury",
  "Performance",
  "Off-Road",
  "Work",
  "Electric",
] as const;

export const ASPIRATIONS = [
  "Naturally Aspirated",
  "Turbocharged",
  "Supercharged",
] as const;

export const DRIVETRAINS = ["FWD", "RWD", "AWD", "4WD"] as const;
export type Drivetrain = (typeof DRIVETRAINS)[number];

export const FUEL_TYPES = [
  "Gasoline",
  "Hybrid",
  "Plug-in Hybrid",
  "Electric",
  "Diesel",
] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const INTERIOR_MATERIALS = [
  "Cloth",
  "Synthetic Leather",
  "Leather",
] as const;

export const CONDITIONS = ["Excellent", "Very Good", "Good", "Fair"] as const;

export const TITLE_STATUSES = ["Clean", "Rebuilt"] as const;

export const PREVIOUS_USES = ["Personal", "Lease", "Fleet", "Rental"] as const;

export const FEATURE_CATEGORIES = [
  "Safety",
  "Technology",
  "Comfort",
  "Exterior",
  "Performance",
  "Off-Road",
  "Towing",
  "Electric",
] as const;

export const PAINTS = {
  White: [
    "Glacier White",
    "Pearl White",
    "Arctic White",
    "Bright White",
    "Bianco Audace",
    "Pristine White",
  ],
  Black: [
    "Shadow Black",
    "Obsidian Black",
    "Jet Black",
    "Midnight Black Metallic",
    "Diamond Black",
    "Crystal Black Silica",
  ],
  Silver: [
    "Celestial Silver",
    "Lunar Silver",
    "Iconic Silver Metallic",
    "Argento Nürburgring",
    "Jubilee Silver",
    "Savile Silver",
  ],
  Gray: [
    "Carbonized Gray",
    "Graphite Gray",
    "Lunar Rock",
    "Magnetic Gray Metallic",
    "Cement",
    "Tungsten",
    "Anthracite Satin",
    "Kemora Gray",
    "Satin Steel Metallic",
    "Steel Gray",
    "Magnetic Force",
  ],
  Red: [
    "Ruby Flare Pearl",
    "Race Red",
    "Soul Red Crystal",
    "Rapid Red",
    "Torch Red",
    "Rosso Mars",
    "Rosso Corsa",
    "Rosso Portofino",
    "Zenith Red Metallic",
    "Kings Red",
  ],
  Blue: [
    "Blueprint",
    "Deep Ocean Blue",
    "Velocity Blue",
    "Atlantis Blue",
    "Portimao Blue",
    "Blu Nethuns",
    "Namaka Blue",
    "Loire Blue",
  ],
  Green: [
    "Eruption Green",
    "Cypress Green",
    "Army Green",
    "Sarge Green",
    "Verde Mantis",
    "Mamba Green",
    "Launch Green",
  ],
  Brown: ["Kona Brown", "Smoked Bourbon", "Sunlit Bronze"],
  Beige: ["Desert Sand", "Gobi", "Zircon Sand"],
  Orange: ["Lava Orange", "Code Orange", "Papaya Spark"],
  Yellow: ["Solar Yellow", "Giallo Modena"],
} as const;
export const COLORS = Object.keys(PAINTS) as [Color, ...Color[]];
export type Color = keyof typeof PAINTS;

const COLOR_OF_PAINT = new Map<string, Color>(
  COLORS.flatMap((color) => PAINTS[color].map((paint) => [paint, color])),
);
export const colorOf = (paint: string) => COLOR_OF_PAINT.get(paint);

export const ACQUISITION_SOURCES = [
  "Trade-in",
  "Auction",
  "Lease Return",
  "Private Purchase",
] as const;
