// The spares: the parts themselves on the parts shelf, each with a part-number
// tag, and wheels in the wheel stand beside it (a "box" in the code and the
// tools, for history). Every part that can be faulty (shared/parts.ts,
// CANDIDATES) has its spare (its part number is the part's `serial`), and
// enough of them for a job's worst case: two wheels or two discs with the same
// number, two handles of a side. Beside them stand look-alikes one misread
// away (an adjacent digit swap, or a character easily taken for another: 1/7,
// 3/8); the other hand's spare is often one too. Nothing else decides fit.
import type { FaultKind } from "./parts.ts";

export type Spare = {
  /** Printed large on the spare's label (its tag, or the sticker on a wheel's tread). */
  partNumber: string;
  name: string;
  brand: string;
  /** The box's size: s, m, or l (the largest a shelf place holds). */
  size: "s" | "m" | "l";
  /** What it is: the `spare:<kind>` model in spares.glb it is shown as. */
  kind: FaultKind;
};

/**
 * Where a spare stands: on a board of the shelf (rack 1-3 from the left as seen
 * facing it, level 1-4 from the bottom, position 1-5 along the board), or in the
 * wheel stand right of the shelf (position 1-4 from the left). Internal: never
 * shown or said; people find a spare by its label and by plain words (`placeWords`).
 */
export type BoxPlace = { on: "shelf"; rack: 1 | 2 | 3; level: 1 | 2 | 3 | 4; pos: 1 | 2 | 3 | 4 | 5 } | { on: "stand"; pos: 1 | 2 | 3 | 4 };

export type ShelfBox = {
  /** "box-01": the internal id the tools take (point_at). Never its part number. Never said aloud. */
  id: string;
  partNumber: string;
  place: BoxPlace;
};

export const SPARES: readonly Spare[] = [
  { partNumber: "WH-1565", name: "Wheel and tyre 245/35 R20", brand: "Kestrel", size: "l", kind: "wheel" },
  { partNumber: "WH-1556", name: "Wheel and tyre 245/40 R19", brand: "Kestrel", size: "l", kind: "wheel" },
  { partNumber: "WH-7565", name: "Wheel and tyre 225/35 R20", brand: "Ferrant", size: "l", kind: "wheel" },
  { partNumber: "MR-4471", name: "Wing mirror, right-hand", brand: "Marlow", size: "m", kind: "mirror" },
  { partNumber: "MR-4417", name: "Wing mirror, left-hand", brand: "Marlow", size: "m", kind: "mirror" },
  { partNumber: "HL-2793", name: "Headlamp unit, left-hand", brand: "Ferrant", size: "m", kind: "headlamp" },
  { partNumber: "HL-2739", name: "Headlamp unit, right-hand", brand: "Ferrant", size: "m", kind: "headlamp" },
  { partNumber: "HL-7293", name: "Fog lamp unit, left-hand", brand: "Brandt", size: "m", kind: "headlamp" },
  { partNumber: "BD-5482", name: "Brake disc, front, 330 mm", brand: "Brandt", size: "m", kind: "disc" },
  { partNumber: "BD-5428", name: "Brake disc, rear, 310 mm", brand: "Brandt", size: "m", kind: "disc" },
  { partNumber: "BD-5432", name: "Brake disc, front, 345 mm", brand: "Norton", size: "m", kind: "disc" },
  { partNumber: "TL-3816", name: "Tail light, left-hand", brand: "Marlow", size: "m", kind: "taillight" },
  { partNumber: "TL-3861", name: "Tail light, right-hand", brand: "Marlow", size: "m", kind: "taillight" },
  { partNumber: "FD-6201", name: "Front fender, left-hand", brand: "Norton", size: "l", kind: "fender" },
  { partNumber: "FD-6210", name: "Front fender, right-hand", brand: "Norton", size: "l", kind: "fender" },
  { partNumber: "RW-7340", name: "Rear wing", brand: "Marlow", size: "l", kind: "wing" },
  { partNumber: "EX-9032", name: "Rear silencer, twin tailpipes", brand: "Brandt", size: "l", kind: "exhaust" },
  { partNumber: "EX-9023", name: "Rear silencer, twin tailpipes, sport", brand: "Kestrel", size: "l", kind: "exhaust" },
  { partNumber: "GR-4150", name: "Front grille", brand: "Ferrant", size: "l", kind: "grille" },
  { partNumber: "GR-4510", name: "Front grille, with camera mount", brand: "Ferrant", size: "l", kind: "grille" },
  { partNumber: "DH-1428", name: "Door handle, left-hand", brand: "Kestrel", size: "s", kind: "handle" },
  { partNumber: "DH-1482", name: "Door handle, right-hand", brand: "Kestrel", size: "s", kind: "handle" },
];

/**
 * Every spare is in the garage: the parts on the shelf, the wheels in the stand. Look-alikes stand beside the right one.
 * A place is 24 cm wide: wider parts stand at every other place (headlamps, discs, tail lights) or alone on their board
 * (a fender, 1 m, on the top of an outer rack; the rear wing, 1.35 m, alone on top of the middle rack under the sign,
 * its ends over the posts; a grille; the exhausts on a bottom board). A part at a row's end is nudged
 * into its bay (web/world/stock.ts). Words count the spares in a row ("third from the left"), never the place.
 */
export const SHELF_BOXES: readonly ShelfBox[] = [
  { id: "box-01", partNumber: "WH-1556", place: { on: "stand", pos: 1 } },
  { id: "box-02", partNumber: "WH-1565", place: { on: "stand", pos: 2 } },
  { id: "box-03", partNumber: "WH-7565", place: { on: "stand", pos: 3 } },
  { id: "box-04", partNumber: "MR-4417", place: { on: "shelf", rack: 2, level: 3, pos: 2 } },
  { id: "box-05", partNumber: "MR-4471", place: { on: "shelf", rack: 2, level: 3, pos: 4 } },
  { id: "box-06", partNumber: "HL-2739", place: { on: "shelf", rack: 2, level: 2, pos: 1 } },
  { id: "box-07", partNumber: "HL-7293", place: { on: "shelf", rack: 2, level: 2, pos: 3 } },
  { id: "box-08", partNumber: "HL-2793", place: { on: "shelf", rack: 2, level: 2, pos: 5 } },
  { id: "box-09", partNumber: "BD-5428", place: { on: "shelf", rack: 3, level: 2, pos: 1 } },
  { id: "box-10", partNumber: "BD-5482", place: { on: "shelf", rack: 3, level: 2, pos: 3 } },
  { id: "box-11", partNumber: "BD-5432", place: { on: "shelf", rack: 3, level: 2, pos: 5 } },
  { id: "box-12", partNumber: "WH-1565", place: { on: "stand", pos: 4 } },
  { id: "box-13", partNumber: "BD-5482", place: { on: "shelf", rack: 3, level: 3, pos: 5 } },
  { id: "box-14", partNumber: "GR-4150", place: { on: "shelf", rack: 3, level: 3, pos: 2 } },
  { id: "box-15", partNumber: "GR-4510", place: { on: "shelf", rack: 3, level: 1, pos: 3 } },
  { id: "box-16", partNumber: "TL-3816", place: { on: "shelf", rack: 1, level: 2, pos: 1 } },
  { id: "box-17", partNumber: "TL-3861", place: { on: "shelf", rack: 1, level: 2, pos: 3 } },
  { id: "box-18", partNumber: "DH-1482", place: { on: "shelf", rack: 1, level: 2, pos: 5 } },
  { id: "box-19", partNumber: "DH-1428", place: { on: "shelf", rack: 1, level: 3, pos: 1 } },
  { id: "box-20", partNumber: "DH-1482", place: { on: "shelf", rack: 1, level: 3, pos: 3 } },
  { id: "box-21", partNumber: "DH-1428", place: { on: "shelf", rack: 1, level: 3, pos: 5 } },
  { id: "box-22", partNumber: "FD-6201", place: { on: "shelf", rack: 1, level: 4, pos: 3 } },
  { id: "box-23", partNumber: "FD-6210", place: { on: "shelf", rack: 3, level: 4, pos: 3 } },
  { id: "box-24", partNumber: "EX-9032", place: { on: "shelf", rack: 2, level: 1, pos: 1 } },
  { id: "box-25", partNumber: "EX-9023", place: { on: "shelf", rack: 2, level: 1, pos: 5 } },
  { id: "box-26", partNumber: "RW-7340", place: { on: "shelf", rack: 2, level: 4, pos: 3 } },
];

const BY_NUMBER = new Map(SPARES.map((s) => [s.partNumber, s]));

export function spareOf(partNumber: string): Spare | null {
  return BY_NUMBER.get(normalise(partNumber)) ?? null;
}

export function boxById(id: string): ShelfBox | null {
  return SHELF_BOXES.find((b) => b.id === id) ?? null;
}

/** Upper case, no spaces, one hyphen after the letters: "hl 2793" → "HL-2793". */
export function normalise(text: string): string {
  const t = text.toUpperCase().replace(/[\s_]+/g, "").replace(/[–—]/g, "-");
  const m = /^([A-Z]{2})-?(.+)$/.exec(t);
  return m ? `${m[1]}-${m[2]}` : t;
}

/** Two codes one misread apart: one confusable character, or two adjacent characters swapped. */
export function oneMisreadApart(a: string, b: string): boolean {
  if (a === b || a.length !== b.length) return false;
  const diff: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff.push(i);
  if (diff.length === 1) return CONFUSABLE.some((group) => group.includes(a[diff[0]]) && group.includes(b[diff[0]]));
  return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
}

/** Characters easily taken for one another, read off a tag or heard. */
const CONFUSABLE = ["0ODQ", "1IL7", "8B3", "5S", "2Z", "6G", "4A", "CG", "EF", "KX", "MN", "UV", "PR", "T7"];

/** The spares one misread away from a part number. */
export function lookAlikes(partNumber: string): Spare[] {
  const n = normalise(partNumber);
  return SPARES.filter((s) => oneMisreadApart(s.partNumber, n));
}

/** How a spare is shown: "wheel" stands in the wheel stand; everything else stands bare on the shelf with its tag. */
export function spareKind(spare: Spare): FaultKind {
  return spare.kind;
}

/** The colour of a brand's tags, in words (web/world/stock.ts paints them). */
export const BRAND_COLOUR: Record<string, string> = { Kestrel: "green", Marlow: "blue", Ferrant: "yellow", Brandt: "black", Norton: "red" };

/** What a spare looks like, in a word or two: the same for both hands, so it never tells which side a fault is. A fog lamp is a lamp too. */
export type SpareLook = "wheel" | "mirror" | "lamp" | "brake disc" | "rear light" | "fender" | "rear wing" | "exhaust" | "grille" | "door handle";

const LOOK: Record<FaultKind, SpareLook> = {
  wheel: "wheel",
  mirror: "mirror",
  headlamp: "lamp",
  disc: "brake disc",
  taillight: "rear light",
  fender: "fender",
  wing: "rear wing",
  exhaust: "exhaust",
  grille: "grille",
  handle: "door handle",
};

export function spareLook(spare: Spare): SpareLook {
  return LOOK[spare.kind];
}

const ORDINAL = ["first", "second", "third", "fourth", "fifth"];
const RACK_WORDS = ["", "left rack", "middle rack", "right rack"];
const LEVEL_WORDS = ["", "bottom shelf", "waist-high shelf", "chest-high shelf", "top shelf"];

const before = (a: BoxPlace, b: BoxPlace) => a.pos < b.pos;
const sameRow = (a: BoxPlace, b: BoxPlace) => (a.on === "stand" ? b.on === "stand" : b.on === "shelf" && a.rack === b.rack && a.level === b.level);

/** What a spare looks like, without its number: "the Ferrant lamp with the yellow tag", "the Kestrel wheel". */
export function boxLook(box: ShelfBox): string {
  const spare = spareOf(box.partNumber);
  const brand = spare?.brand ?? "";
  if (box.place.on === "stand") return `the ${brand} wheel`;
  const colour = BRAND_COLOUR[brand];
  return `the ${brand} ${spare ? spareLook(spare) : "part"}${colour ? ` with the ${colour} tag` : ""}`;
}

/** Where a box stands, after its look: ", third from the left on the waist-high shelf of the middle rack". */
function placeTail(box: ShelfBox, present: readonly ShelfBox[]): string {
  const row = present.filter((b) => b.id !== box.id && sameRow(b.place, box.place));
  const nth = row.filter((b) => before(b.place, box.place)).length;
  const count = row.length + 1;
  const which = count === 1 ? "" : `, ${ORDINAL[nth]} from the left`;
  if (box.place.on === "stand") return `${which} in the wheel stand right of the shelf`;
  const p = box.place;
  return `${which} on the ${LEVEL_WORDS[p.level]} of the ${RACK_WORDS[p.rack]}`;
}

/**
 * Where a box is, in plain words, from where it stands among the boxes still
 * there (`present`, which should include it): "the Ferrant lamp with the yellow
 * tag, third from the left on the waist-high shelf of the middle rack"; "the Kestrel
 * wheel, second from the left in the wheel stand right of the shelf".
 */
export function placeWords(box: ShelfBox, present: readonly ShelfBox[] = SHELF_BOXES): string {
  return `${boxLook(box)}${placeTail(box, present)}`;
}

/**
 * A box taken from its place (in hand), by where it stood among the boxes still there:
 * "the Ferrant lamp with the yellow tag that stood third from the left on the waist-high shelf of the middle rack".
 */
export function takenWords(box: ShelfBox, present: readonly ShelfBox[]): string {
  return `${boxLook(box)} that stood${placeTail(box, [...present.filter((b) => b.id !== box.id), box]).replace(/^,/, "")}`;
}
