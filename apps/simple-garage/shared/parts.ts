// The car in the garage: the parts the glasses can name, and the parts that
// can be faulty. The single source of truth: the 3D model (web/world/car), the
// HUD, the job (shared/job.ts) and the assistant all read it.
//
// Every job draws its own faults from the candidates (`drawFaults`): 3 to 5,
// never more than two of a kind. A candidate's `serial` is the part number of
// its spare (nothing on the car shows it): the spare whose part number equals
// it is the one that fits.

/** The kinds of fault; a job has at most two of each. */
export type FaultKind = "wheel" | "mirror" | "headlamp" | "disc" | "taillight" | "fender" | "wing" | "exhaust" | "grille" | "handle";

export type CarPart = {
  id: string;
  /** What the HUD shows and the technician says. */
  name: string;
  /** Where on the car, in words, for the assistant. */
  location: string;
  /** Candidates only: the kind of fault. */
  kind?: FaultKind;
  /** Candidates only: what is wrong when it is faulty, as it is seen. Also the brief for the 3D model. */
  fault?: string;
  /** Candidates only: the part number of its spare. */
  serial?: string;
};

function p<const I extends string>(id: I, name: string, location: string, fault?: { kind: FaultKind; fault: string; serial: string }) {
  return { id, name, location, ...fault };
}

const flat = () => ({ kind: "wheel" as const, fault: "Tyre flat, sagging on the rim, a nail in the tread", serial: "WH-1565" });
const scored = () => ({ kind: "disc" as const, fault: "Disc deeply scored and rusted, a lip at its edge", serial: "BD-5482" });
const mirror = (serial: string) => ({ kind: "mirror" as const, fault: "Housing cracked and hanging on its cable, glass smashed, shards on the floor", serial });
const headlamp = (serial: string) => ({ kind: "headlamp" as const, fault: "Lens shattered with a hole, reflector bent, glass on the floor", serial });
const taillight = (serial: string) => ({ kind: "taillight" as const, fault: "Lens cracked through, a piece knocked out, red shards on the floor", serial });
const fender = (serial: string) => ({ kind: "fender" as const, fault: "Panel dented in over the wheel arch, paint gouged to the primer", serial });
const handle = (serial: string) => ({ kind: "handle" as const, fault: "Handle snapped, its front half on the floor", serial });

const DEFS = [
  // Grouped by kind, the candidates among the sound parts, the left before the right:
  // nothing that iterates the registry says anything about this job's faults.
  p("wheel_front_left", "Front-left wheel", "outside, at the front-left wheel", flat()),
  p("wheel_front_right", "Front-right wheel", "outside, at the front-right wheel", flat()),
  p("wheel_rear_left", "Rear-left wheel", "outside, at the rear-left wheel", flat()),
  p("wheel_rear_right", "Rear-right wheel", "outside, at the rear-right wheel", flat()),
  p("mirror_left", "Left wing mirror", "outside, on the left front door", mirror("MR-4417")),
  p("mirror_right", "Right wing mirror", "outside, on the right front door", mirror("MR-4471")),
  p("headlamp_front_left", "Front-left headlamp", "outside, at the front left corner", headlamp("HL-2793")),
  p("headlamp_front_right", "Front-right headlamp", "outside, at the front right corner", headlamp("HL-2739")),
  p("taillight_left", "Left tail light", "outside, at the rear left corner", taillight("TL-3816")),
  p("taillight_right", "Right tail light", "outside, at the rear right corner", taillight("TL-3861")),
  p("brake_disc_front_left", "Front-left brake disc", "outside, behind the front-left alloy wheel; crouch to see it through the spokes", scored()),
  p("brake_disc_front_right", "Front-right brake disc", "outside, behind the front-right alloy wheel; crouch to see it through the spokes", scored()),
  p("brake_disc_rear_left", "Rear-left brake disc", "outside, behind the rear-left alloy wheel; crouch to see it through the spokes"),
  p("brake_disc_rear_right", "Rear-right brake disc", "outside, behind the rear-right alloy wheel; crouch to see it through the spokes"),
  p("fender_front_left", "Left front fender", "outside, the panel over the front-left wheel", fender("FD-6201")),
  p("fender_front_right", "Right front fender", "outside, the panel over the front-right wheel", fender("FD-6210")),
  p("wing_rear", "Rear wing", "outside, the spoiler on the boot lid", { kind: "wing", fault: "Torn off one of its mounts and standing up off the boot lid, the paint cracked round the torn foot", serial: "RW-7340" }),
  p("door_handle_front_left", "Front-left door handle", "outside, on the left front door", handle("DH-1428")),
  p("door_handle_front_right", "Front-right door handle", "outside, on the right front door", handle("DH-1482")),
  p("door_handle_rear_left", "Rear-left door handle", "outside, on the left rear door", handle("DH-1428")),
  p("door_handle_rear_right", "Rear-right door handle", "outside, on the right rear door", handle("DH-1482")),
  p("exhaust", "Exhaust", "outside, the tailpipes under the rear bumper", { kind: "exhaust", fault: "Tailpipes rusted through, crusted brown, flaking", serial: "EX-9032" }),
  p("grille", "Grille", "outside, in the front bumper between the headlamps", { kind: "grille", fault: "Grille broken in, a hole and white stress cracks, the badge crooked", serial: "GR-4150" }),
  p("door_left", "Left door", "outside, on the left"),
  p("door_right", "Right door", "outside, on the right"),
  p("bonnet", "Bonnet", "outside, the front of the car"),
  p("boot", "Boot", "outside, the rear of the car"),
] as const;

export type PartId = (typeof DEFS)[number]["id"];

export const CAR_PARTS: readonly (CarPart & { id: PartId })[] = DEFS;

/** A candidate: a part that can be faulty, with a kind, a fault and its spare's part number. */
export type Candidate = CarPart & { id: PartId; kind: FaultKind; fault: string; serial: string };

/** Every part that can be faulty, in registry order. */
export const CANDIDATES: readonly Candidate[] = CAR_PARTS.filter((part): part is Candidate => !!part.kind);

const PART_BY_ID = new Map<PartId, CarPart & { id: PartId }>(CAR_PARTS.map((part) => [part.id, part]));

export function getPart(id: PartId): CarPart & { id: PartId } {
  return PART_BY_ID.get(id)!;
}

export function isPartId(id: unknown): id is PartId {
  return typeof id === "string" && PART_BY_ID.has(id as PartId);
}

/** A part that can be faulty (it can come off); whether it is, is the job's (`JobState.faults`). */
export function isCandidate(id: unknown): id is PartId {
  return isPartId(id) && !!getPart(id).kind;
}

export function kindOf(id: PartId): FaultKind | null {
  return getPart(id).kind ?? null;
}

// ── The complaints ──────────────────────────────────────────────────────────

/**
 * What the customer says about a fault of each kind: never a side, never front
 * or rear, so a complaint cannot narrow a fault to one of its siblings. A job
 * with two faults of a kind uses both lines, in the order the faults were drawn.
 */
export const COMPLAINTS: Record<FaultKind, readonly [string, string]> = {
  wheel: ["It pulls to one side and thumps.", "A tyre went flat on the way here."],
  mirror: ["Someone clipped my mirror in a car park.", "A wing mirror got knocked off in a narrow street."],
  headlamp: ["One of my headlights is out since I touched a bollard.", "A stone smashed a headlight on the motorway."],
  disc: ["It grinds when I brake.", "There is a scraping from a wheel every time I brake."],
  taillight: ["Someone reversed into me and cracked a rear light.", "A tail light is broken, the police stopped me for it."],
  fender: ["I scraped a post and dented a front fender.", "There is a dent over one of the front wheels."],
  wing: ["Someone backed into the boot and the spoiler came loose.", "The rear spoiler flaps about at speed."],
  exhaust: ["The exhaust rattles and it looks rotten.", "The exhaust has gone rusty and loud."],
  grille: ["I nudged the car in front and cracked the grille.", "The grille at the front is broken."],
  handle: ["A door handle snapped off in my hand.", "One of the door handles is broken."],
};

/** The complaint for each fault, in the faults' order: a kind's first fault gets its first line, the second its second. */
/** Where to look for a complaint's fault: the kind, every sibling, never a side (the assistant's guidance). */
export const WHERE_TO_LOOK: Record<FaultKind, string> = {
  wheel: "walk round the car and look at each tyre",
  mirror: "look at both door mirrors",
  headlamp: "look at both headlamps, at the front",
  disc: "crouch at each front wheel and look through the spokes at the brake disc",
  taillight: "look at both tail lights, at the back",
  fender: "look at both front fenders, over the front wheels",
  wing: "look at the rear wing on the boot lid",
  exhaust: "crouch at the back and look at the tailpipes under the bumper",
  grille: "look at the grille, at the front",
  handle: "look at each door handle",
};

export function complaintsFor(faults: readonly PartId[]): { kind: FaultKind; complaint: string }[] {
  const seen = new Map<FaultKind, number>();
  return faults.map((id) => {
    const kind = kindOf(id)!;
    const n = seen.get(kind) ?? 0;
    seen.set(kind, n + 1);
    return { kind, complaint: COMPLAINTS[kind][Math.min(n, 1)] };
  });
}

// ── Drawing a job's faults ──────────────────────────────────────────────────

export const MIN_FAULTS = 3;
export const MAX_FAULTS = 5;
/** No job has more than this many faults of one kind. */
export const MAX_PER_KIND = 2;

/** A small seeded generator (mulberry32): the same seed draws the same job. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A job's faults: 3 to 5 candidates, at most two of a kind, in a random order (the order of the job card). */
export function drawFaults(random: () => number = Math.random): PartId[] {
  const count = MIN_FAULTS + Math.floor(random() * (MAX_FAULTS - MIN_FAULTS + 1));
  const pool = CANDIDATES.map((c) => c.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const perKind = new Map<FaultKind, number>();
  const faults: PartId[] = [];
  for (const id of pool) {
    if (faults.length === count) break;
    const kind = kindOf(id)!;
    if ((perKind.get(kind) ?? 0) >= MAX_PER_KIND) continue;
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
    faults.push(id);
  }
  return faults;
}

/** Whether a list is a valid job: 3 to 5 distinct candidates, at most two of a kind. */
export function isValidJob(faults: readonly unknown[]): faults is PartId[] {
  if (faults.length < MIN_FAULTS || faults.length > MAX_FAULTS || new Set(faults).size !== faults.length) return false;
  if (!faults.every(isCandidate)) return false;
  const perKind = new Map<FaultKind, number>();
  for (const id of faults as PartId[]) perKind.set(kindOf(id)!, (perKind.get(kindOf(id)!) ?? 0) + 1);
  return [...perKind.values()].every((n) => n <= MAX_PER_KIND);
}

/** The faults of the first version of the demo, one at each corner: for tests and fixed screenshots (`?faults=classic`). */
export const CLASSIC_FAULTS: readonly PartId[] = ["wheel_rear_left", "mirror_right", "headlamp_front_left", "brake_disc_front_right"];
