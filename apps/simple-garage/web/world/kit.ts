// The tags that make an object of the car mean something to the world and the
// HUD (see car/index.ts):
//
//   part("mirror_right", object)      → the object (and all its children) IS that part
//   repaired("mirror_right", object)  → the part as it looks fixed
//   debris("mirror_right", object)    → goes when the part is fixed
//
// Nothing here may touch the DOM at import time: the registry test builds the
// car in Node.
import * as THREE from "three";
import { getPart, type PartId } from "../../shared/parts.ts";

/** Mark an object (with everything under it) as a part of the car. Returns the object. */
export function part<T extends THREE.Object3D>(id: PartId, object: T): T {
  getPart(id); // a typo is a compile error; this guards a cast
  object.userData.partId = id;
  object.name = id;
  return object;
}

/**
 * The same part as it looks once a spare has been fitted: undamaged, clean,
 * new-looking. Built at the same place as the damaged `part(id, ...)` object
 * and swapped in for it by the world when the job says the part was repaired.
 */
export function repaired<T extends THREE.Object3D>(id: PartId, object: T): T {
  getPart(id);
  object.userData.repairedFor = id;
  object.name = `repaired:${id}`;
  return object;
}

/**
 * Something that is only there because the part is broken and is not under the
 * part's own object: a puddle or shards on the floor, a stain on a neighbour.
 * The world removes it when the part is repaired.
 */
export function debris<T extends THREE.Object3D>(id: PartId, object: T): T {
  getPart(id);
  object.userData.debrisOf = id;
  return object;
}

/** Deterministic pseudo-random numbers in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
