// The car, behind one seam. Whatever builds or loads the model (today the GLB
// loader, glb.ts) returns it tagged with the registry's ids (shared/parts.ts),
// through the kit's tags:
//
//   part(id, object)      every registry part: exactly one object, all its meshes under it, never nested in another part
//   repaired(id, object)  every candidate (a part that can be faulty): the part as it looks fixed, a sibling of the part at the same place
//   debris(id, object)    things outside the part that exist only because of its fault (shards, glass); go when it is fixed
//
// The world (world.ts) finds everything by these tags; nothing else about the
// model is assumed, except that it stands in the frame of layout.ts (metres,
// +X the car's front, +Y up, +Z the car's right, on its wheels on the floor).
import type * as THREE from "three";
import carUrl from "../../assets/car.glb?url";
import { parseCar } from "./glb.ts";

export type BuiltCar = {
  object: THREE.Group;
  /** Boxes the technician cannot walk into. */
  colliders: THREE.Box3[];
};

// Dev only: ?car=<name> loads apps/simple-garage/.dev/<name>.glb instead (a folder git ignores, never
// in the build), e.g. a more detailed car to compare against.
function carSource(): string {
  const name = import.meta.env.DEV ? new URLSearchParams(location.search).get("car") : null;
  return name && /^[\w.-]+$/.test(name) ? `/apps/simple-garage/.dev/${name}.glb` : carUrl;
}

export async function loadCar(): Promise<BuiltCar> {
  const response = await fetch(carSource());
  if (!response.ok) throw new Error(`car.glb: HTTP ${response.status}`);
  return parseCar(await response.arrayBuffer());
}
