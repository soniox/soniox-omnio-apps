// Where everything is. One frame for the whole world, in metres:
//   +X = the car's front, +Y = up, +Z = the car's right (passenger side).
// The car is left-hand drive: the driver sits at -Z. The car's centre (midway
// between the axles, on the centre line) is at x = 0, z = 0. The floor is y = 0.

/**
 * The car (the Toyama XR saloon, web/assets/car.glb), standing on its wheels
 * on the floor: x = 0 midway between the axles, z = 0 its centre line, y = 0
 * the floor. Measured from the model.
 */
export const CAR_DIMS = {
  noseX: 2.22,
  tailX: -2.22,
  width: 1.75, // body sides at z = ±0.874; the mirrors reach ±0.973
  frontAxleX: 1.2625,
  rearAxleX: -1.2625,
  wheelZ: 0.759, // wheel centres at z = ±0.759 (0.754 left, 0.764 right)
  wheelRadius: 0.331,
  tyreWidth: 0.235,
  /** The flat underside plate's lowest point. */
  floorY: 0.15,
  roofY: 1.45,
} as const;

/** The garage room. The roller door is an opening in the wall behind the car. */
export const ROOM = {
  xMin: -6,
  xMax: 6,
  zMin: -4.5,
  zMax: 4.5,
  height: 3.6,
  door: { wallX: -6, zMin: -2, zMax: 2, height: 2.8 },
  /** Outside, the forecourt you can walk on reaches this far. */
  forecourtXMin: -11,
} as const;

/** Things with an agreed place, so the car and the garage don't collide. */
export const PLACES = {
  /** Floor around the car that the garage keeps free of furniture. */
  keepClear: { xMin: -4.9, xMax: 3.4, zMin: -2.6, zMax: 2.4 },
  /** Parts shelf along the left wall (z = ROOM.zMin). */
  shelf: { xMin: -4.2, xMax: -0.6, z: -4.2 },
  /** Workbench along the right wall (z = ROOM.zMax). */
  workbench: { xMin: -1, xMax: 3, z: 4.1 },
  /** The scrap bin for broken parts, against the right wall between the drums and the bench. */
  bin: { x: -3.0, z: 3.95 },
} as const;

/**
 * The technician is 175 cm tall. Eye height is about stature − 12 cm (1.63 m
 * barefoot), plus 2 cm of work boots. Crouched, they squat on their heels and
 * lean the head forward, about 0.76 m; from there the brake disc's mark shows
 * whole through the spokes (checked by ray-casting the car from 0.6-0.9 m).
 */
export const EYE_HEIGHT = 1.65;
export const CROUCH_HEIGHT = 0.76;
