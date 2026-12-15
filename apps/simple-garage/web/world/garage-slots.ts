// Where the spares stand in the world: the shelf's racks (SHELF) and the wheel
// stand right of them (WHEEL_STAND), and where each box of shared/spares.ts goes
// (`stockPlace`). Shared by the garage builder (garage-shelf.ts: the racks, the
// stand, their colliders) and stock.ts (the cartons and wheels). No DOM.
//
// A carton's place `position` is the bottom-centre of its FRONT face (the face
// with the label); it extends backwards along local -Z. A wheel's `position` is
// the floor under its hub; it stands upright, axle along X, tread to the room (+Z).
// `yaw` turns local +Z to face out: 0 for both.
import * as THREE from "three";
import type { BoxPlace } from "../../shared/spares.ts";
import { CAR_DIMS, PLACES, ROOM } from "./layout.ts";

export type StockPlace = { position: THREE.Vector3; yaw: number };

// ── Shelf ──────────────────────────────────────────────────────────────────
// Three bays, each one Poly Haven "worn_metal_rack" (0.915 m wide, 0.6 m deep,
// boards at 0.43, 0.92, 1.41 and 1.90 m) stretched to the bay width.
export const SHELF = {
  bays: 3,
  bayW: 1.25,
  /** Left end of the racking; the right end is PLACES.shelf.xMax. */
  xMin: PLACES.shelf.xMax - 3 * 1.25,
  xMax: PLACES.shelf.xMax,
  /** The wall behind the racking. */
  zBack: ROOM.zMin,
  depth: 0.6,
  height: 1.9,
  post: 0.04,
  /** Top of the boards, from the bottom (level 1) to the top (level 4); index 0 unused. */
  levelY: [0, 0.43, 0.92, 1.41, 1.9] as readonly number[],
  /** Where the front faces of the boxes are: just behind the front edge of the boards. */
  frontZ: ROOM.zMin + 0.6 - 0.035,
} as const;

/** The x of the centre of place `pos` (1–5) along a board of rack `rack` (1–3). */
export function shelfPlaceX(rack: number, pos: number): number {
  const left = SHELF.xMin + (rack - 1) * SHELF.bayW + SHELF.post / 2;
  return left + (pos - 0.5) * ((SHELF.bayW - SHELF.post) / 5);
}

// ── Wheel stand ────────────────────────────────────────────────────────────
// A low steel stand on the floor against the wall, right of the racking: the
// wheels stand upright side by side in its cradle (two rails), tread to the room.
export const WHEEL_STAND = {
  /** Wheels in it, and their spacing along X (a tyre is 0.28 m wide). */
  count: 4,
  pitch: 0.42,
  /** The centre of the first wheel: clear of the racking's right end. */
  x0: SHELF.xMax + 0.5,
  /** The wheels' centre line (the hub's z), clear of the wall. */
  z: ROOM.zMin + 0.14 + CAR_DIMS.wheelRadius,
  /** The cradle rails: half the gap between them (z), the height of their tops. */
  railHalfGap: 0.15,
  railTop: 0.055,
} as const;

/** The x of wheel `pos` (1–4) in the stand. */
export const standX = (pos: number) => WHEEL_STAND.x0 + (pos - 1) * WHEEL_STAND.pitch;

/** The height of the hub of a wheel of radius r resting in the cradle. */
export const hubHeight = (r: number) => WHEEL_STAND.railTop + Math.sqrt(Math.max(0, r * r - WHEEL_STAND.railHalfGap ** 2));

/** Where a box stands in the world. */
export function stockPlace(place: BoxPlace): StockPlace {
  if (place.on === "stand") return { position: new THREE.Vector3(standX(place.pos), 0, WHEEL_STAND.z), yaw: 0 };
  return { position: new THREE.Vector3(shelfPlaceX(place.rack, place.pos), SHELF.levelY[place.level], SHELF.frontZ), yaw: 0 };
}
