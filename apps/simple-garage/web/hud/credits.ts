// Every third-party asset the app shows, for the Credits overlay (panels.tsx).
// The same list as CREDITS.md: keep the two in step.

export type Credit = { what: string; title: string; author: string; url: string; licence: string; licenceUrl?: string; note?: string };

const CC0 = "CC0";
const ph = (slug: string) => `https://polyhaven.com/a/${slug}`;
const acg = (slug: string) => `https://ambientcg.com/a/${slug}`;

export const CREDIT_GROUPS: { title: string; items: Credit[] }[] = [
  {
    title: "Car",
    items: [
      {
        what: "The car",
        title: "Generic Toyama XR Sedan",
        author: "mk2design",
        url: "https://skfb.ly/oQIQH",
        licence: "CC BY 4.0",
        licenceUrl: "http://creativecommons.org/licenses/by/4.0/",
        note: "Modified: split into parts, damaged and repaired versions of twenty-one parts, decimated, textures resized and recompressed.",
      },
    ],
  },
  {
    title: "Garage",
    items: [
      { what: "HDRI", title: "Garage", author: "Greg Zaal", url: ph("garage"), licence: CC0 },
      { what: "Rack", title: "Worn Metal Rack", author: "Luca B", url: ph("worn_metal_rack"), licence: CC0 },
      { what: "Tool cart", title: "Tool Cart", author: "Savva Zakharov", url: ph("tool_cart"), licence: CC0 },
      { what: "Tool chest", title: "Metal Tool Chest", author: "John Hutcheson, Yann Kervran", url: ph("metal_tool_chest"), licence: CC0 },
      { what: "Tyres", title: "Old Tyre", author: "MP", url: ph("old_tyre"), licence: CC0 },
      { what: "Red drum", title: "Barrel 01", author: "Jorge Camacho", url: ph("Barrel_01"), licence: CC0 },
      { what: "Blue drum", title: "Barrel 03", author: "Serhii Khromov", url: ph("barrel_03"), licence: CC0 },
      { what: "Vice", title: "Bench Vice 01", author: "Antanas Kep, Yann Kervran", url: ph("bench_vice_01"), licence: CC0 },
      { what: "Wrench", title: "Combination Wrench", author: "BKS", url: ph("combination_wrench"), licence: CC0 },
      { what: "Ratchet", title: "Ratchet Wrench", author: "John Hutcheson", url: ph("ratchet_wrench"), licence: CC0 },
      { what: "Pliers", title: "Pliers", author: "PierreB3D", url: ph("pliers"), licence: CC0 },
      { what: "Screwdriver", title: "Screwdriver", author: "PierreB3D", url: ph("screwdriver"), licence: CC0 },
      { what: "Spray can", title: "Lubricant Spray", author: "James Ray Cock", url: ph("lubricant_spray"), licence: CC0 },
      { what: "Oil can", title: "Small Oil Can 01", author: "Raven van de Werken", url: ph("small_oil_can_01"), licence: CC0 },
      { what: "Pendant lamps", title: "Hanging Industrial Lamp", author: "Kuutti Siitonen", url: ph("hanging_industrial_lamp"), licence: CC0 },
      { what: "Wall lamps", title: "Industrial Wall Lamp", author: "Kuutti Siitonen", url: ph("industrial_wall_lamp"), licence: CC0 },
      { what: "Jerrycan", title: "Metal Jerrycan", author: "Sean Buckley", url: ph("metal_jerrycan"), licence: CC0 },
      { what: "Floor", title: "Concrete 034", author: "ambientCG", url: acg("Concrete034"), licence: CC0 },
      { what: "Walls", title: "Painted Bricks 004", author: "ambientCG", url: acg("PaintedBricks004"), licence: CC0 },
      { what: "Steel plate", title: "Diamond Plate 006 C", author: "ambientCG", url: acg("DiamondPlate006C"), licence: CC0 },
      { what: "Ceiling, door", title: "Corrugated Steel 005", author: "ambientCG", url: acg("CorrugatedSteel005"), licence: CC0 },
      { what: "Wood", title: "Wood 087", author: "ambientCG", url: acg("Wood087"), licence: CC0 },
      { what: "Cartons", title: "Cardboard 002", author: "ambientCG", url: acg("Cardboard002"), licence: CC0 },
    ],
  },
];
