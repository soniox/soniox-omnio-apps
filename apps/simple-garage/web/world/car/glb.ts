// The car from web/assets/car.glb: the Toyama XR
// saloon, cleaned and cut into parts, every part a job can draw as a fault
// modelled damaged and repaired. It stands
// on its own wheels on the floor. Its nodes carry glTF extras `sg_tag` (part |
// repaired | debris) and `sg_id` (the registry id), read here instead of
// the node names, which three.js sanitizes (`part:mirror_right` loads as
// "partmirror_right"; the name as written is in `userData.name`). This file tags
// them with the kit, puts the floor debris on the floor and builds the collider.
// No DOM: the registry test parses the file in Node (without textures).
import * as THREE from "three";
import { GLTFLoader, type GLTFLoaderPlugin } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { isPartId, type PartId } from "../../../shared/parts.ts";
import { debris, part, repaired } from "../kit.ts";
import { CAR_DIMS } from "../layout.ts";
import type { BuiltCar } from "./index.ts";

export type ParseOptions = {
  /** False skips every texture (Node has no image decoder). Default true. */
  textures?: boolean;
};

export async function parseCar(data: ArrayBuffer, options: ParseOptions = {}): Promise<BuiltCar> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  if (options.textures === false) {
    // a plugin answering for every texture (also replacing the built-in WebP/AVIF/Basis ones, which would decode)
    for (const name of ["EXT_texture_webp", "EXT_texture_avif", "KHR_texture_basisu", "sg_no_textures"]) {
      loader.register(() => ({ name, loadTexture: () => Promise.resolve(null) }) as unknown as GLTFLoaderPlugin);
    }
  }
  const gltf = await loader.parseAsync(data, "");
  const model = gltf.scene;

  const object = new THREE.Group();
  object.name = "car";
  object.add(model);

  type Tagged = { kind: string; id: PartId; object: THREE.Object3D };
  const tagged: Tagged[] = [];
  model.traverse((o) => {
    const { sg_tag: kind, sg_id: id } = o.userData;
    if (typeof kind !== "string") return;
    if (!isPartId(id)) throw new Error(`car.glb: ${kind} "${id}" is not in the registry (shared/parts.ts)`);
    tagged.push({ kind, id, object: o });
  });

  for (const { kind, id, object: o } of tagged) {
    if (kind === "part") part(id, o);
    else if (kind === "repaired") repaired(id, o);
    else if (kind === "debris") debris(id, o);
  }

  object.updateMatrixWorld(true);
  for (const { kind, id, object: o } of tagged) {
    if (kind === "debris" && o.userData.sg_ground === "floor") {
      // shards, glass: lying on the floor (y = 0, 1 mm clear of it) under where they were built
      const box = new THREE.Box3().setFromObject(o);
      o.position.y += (0.001 - box.min.y) / o.parent!.getWorldScale(new THREE.Vector3()).y;
    }
  }

  object.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mesh.castShadow = !materials.some((m) => m.transparent);
    mesh.receiveShadow = true;
  });

  // You can't walk through the car: one box from the floor to the roof, its sides 0.12 m inside the body's.
  const half = CAR_DIMS.width / 2 - 0.12;
  const colliders = [new THREE.Box3(new THREE.Vector3(CAR_DIMS.tailX + 0.1, 0, -half), new THREE.Vector3(CAR_DIMS.noseX - 0.1, CAR_DIMS.roofY, half))];
  return { object, colliders };
}
