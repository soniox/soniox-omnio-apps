// The furniture and clutter round the walls: the workbench (built here, PBR
// wood and steel) with its vice, tool chest and hand tools, the tool cart,
// drums, tyres and the lamps. All from props.glb (garage-assets.ts); positions
// are derived from ROOM and PLACES, and everything stays out of PLACES.keepClear.
import * as THREE from "three";
import { type GarageAssets, metreUVs, placeProp } from "./garage-assets.ts";
import { contact, solid, type Ctx } from "./garage-util.ts";
import { PLACES, ROOM } from "./layout.ts";

/** The pendant lamps' bulbs, for the lights in garage.ts. */
export type PropLights = { pendants: THREE.Vector3[] };

export function buildProps(ctx: Ctx, assets: GarageAssets): PropLights {
  const { g } = ctx;
  const put = (name: string, pos: [number, number, number], ry = 0, scale: number | [number, number, number] = 1) => placeProp(assets, g, name, pos, ry, scale);
  /** Move a placed prop up or down so its lowest point is at `y`: it stands on the surface there, neither floating nor sunk. */
  const rest = (o: THREE.Object3D, y: number) => {
    o.updateMatrixWorld(true);
    o.position.y += y - new THREE.Box3().setFromObject(o, true).min.y;
    o.updateMatrixWorld(true);
    return o;
  };
  /** Place a prop standing on the surface at height `y`. */
  const stand = (name: string, x: number, y: number, z: number, ry = 0) => rest(put(name, [x, y, z], ry), y);

  // ---- workbench along the right wall -----------------------------------
  const bench = { x0: PLACES.workbench.xMin, len: 2.4, depth: 0.72, top: 0.92 };
  const zBack = ROOM.zMax;
  const zc = zBack - bench.depth / 2;
  const cx = bench.x0 + bench.len / 2;
  const wood = assets.pbr("wood", { repeat: [1 / 0.9, 1 / 0.9], roughness: 0.9 });
  const steel = assets.pbr("plate", { color: 0x2c3a46, noColor: true, repeat: [4, 4], roughness: 0.6, metalness: 0.5, normalScale: 0.15 });
  const slab = (size: [number, number, number], m: THREE.Material, pos: [number, number, number]) => {
    const geo = new THREE.BoxGeometry(...size);
    geo.translate(pos[0], pos[1] + size[1] / 2, pos[2]);
    metreUVs(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  slab([bench.len, 0.05, bench.depth], wood, [cx, bench.top - 0.05, zc]);
  slab([bench.len - 0.08, 0.03, bench.depth - 0.1], wood, [cx, 0.16, zc]); // lower shelf
  for (const x of [bench.x0 + 0.05, bench.x0 + bench.len - 0.05]) {
    for (const z of [zc - bench.depth / 2 + 0.05, zc + bench.depth / 2 - 0.05]) slab([0.05, bench.top - 0.05, 0.05], steel, [x, 0, z]);
    slab([0.05, 0.05, bench.depth - 0.1], steel, [x, 0.11, zc]);
  }
  slab([bench.len - 0.1, 0.06, 0.03], steel, [cx, bench.top - 0.11, zc - bench.depth / 2 + 0.03]); // front rail
  slab([bench.len, 0.5, 0.02], wood, [cx, bench.top, zBack - 0.01]).userData.noGaze = true; // splash board
  solid(ctx, cx, zc, bench.len, bench.depth, bench.top);
  contact(ctx, cx, zc, bench.len, bench.depth);

  // on the bench: the vice at the left end, the red tool chest at the right, hand tools between
  const top = bench.top;
  const front = zc - bench.depth / 2;
  put("vice", [bench.x0 + 0.3, top, front + 0.16], Math.PI);
  stand("tool_chest", bench.x0 + bench.len - 0.45, top, zc + 0.08, Math.PI);
  stand("wrench", cx - 0.35, top, zc - 0.05, 1.2);
  const ratchet = put("ratchet", [cx - 0.1, top, zc - 0.12]);
  ratchet.rotation.set(0, 0.3, Math.PI / 2);
  rest(ratchet, top);
  const pliers = put("pliers", [cx + 0.12, top, zc - 0.02]);
  pliers.rotation.set(Math.PI / 2, 0, 0.5);
  rest(pliers, top);
  const screwdriver = put("screwdriver", [cx + 0.3, top, zc - 0.14]);
  screwdriver.rotation.set(Math.PI / 2, 0, -0.9);
  rest(screwdriver, top);
  stand("spray", cx - 0.62, top, zc + 0.18, 0.4);
  stand("oil_can", cx + 0.05, top, zc + 0.2, -0.5);
  // under the bench, on its lower shelf (top at 0.19 m): a jerrycan
  stand("jerrycan", bench.x0 + 0.6, 0.19, zc + 0.05, Math.PI / 2);

  // two pendants over the bench
  const pendants: THREE.Vector3[] = [];
  for (const x of [bench.x0 + 0.6, bench.x0 + bench.len - 0.6]) {
    const p = put("pendant", [x, ROOM.height, zc - 0.05], 0);
    p.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.name?.includes("glass")) {
        m.emissive = new THREE.Color(0xffd9a8);
        m.emissiveIntensity = 3;
      }
      o.castShadow = false;
    });
    pendants.push(new THREE.Vector3(x, ROOM.height - 1.2, zc - 0.05));
  }

  // ---- tool cart, beside the bench --------------------------------------
  const cartX = bench.x0 + bench.len + 0.85;
  const cartZ = zBack - 0.42;
  stand("tool_cart", cartX, 0, cartZ, Math.PI);
  solid(ctx, cartX, cartZ, 1.3, 0.78, 0.97);
  contact(ctx, cartX, cartZ, 1.3, 0.78);

  // ---- drums in the corner by the door, tyres in the front corner ----------
  const drums: [string, number, number, number][] = [
    ["barrel_blue", ROOM.xMin + 0.5, ROOM.zMax - 0.5, 0.4],
    ["barrel_red", ROOM.xMin + 1.15, ROOM.zMax - 0.42, 2.2],
  ];
  for (const [name, x, z, ry] of drums) {
    stand(name, x, 0, z, ry);
    solid(ctx, x, z, 0.64, 0.64, 0.93);
    contact(ctx, x, z, 0.7, 0.7);
  }
  const tyreX = ROOM.xMax - 0.5;
  const tyreZ = ROOM.zMin + 0.5;
  // four flat, each on the one below (a tyre is upright in props.glb: its axis along z)
  let stackTop = 0;
  let r = 0;
  for (let i = 0; i < 4; i++) {
    const t = put("tyre", [tyreX, 0, tyreZ - (i % 2) * 0.015], i * 0.7);
    t.rotation.order = "YXZ"; // lay it flat, then spin it about the vertical
    t.rotation.x = Math.PI / 2;
    rest(t, stackTop);
    const b = new THREE.Box3().setFromObject(t, true);
    stackTop = b.max.y;
    r = (b.max.x - b.min.x) / 2;
  }
  // one more on its tread on the floor in front of the stack, its axis towards it, leaning in
  // until the top of its tread touches the stack's side
  const lean = put("tyre", [tyreX - 2 * r, 0, tyreZ], 0);
  lean.rotation.set(0, Math.PI / 2, -0.16, "ZYX"); // turned to face the stack, then its top tipped towards it
  rest(lean, 0);
  lean.position.x += tyreX - r - new THREE.Box3().setFromObject(lean, true).max.x;
  solid(ctx, tyreX - 0.15, tyreZ, 0.95, 0.65, 0.7);
  contact(ctx, tyreX - 0.15, tyreZ, 0.9, 0.65);

  // ---- wall lamps beside the window and the door ---------------------------
  const wallLamp = (x: number, z: number, ry: number) => {
    const l = put("wall_lamp", [x, 2.3, z], ry);
    l.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.name?.includes("glass")) {
        m.emissive = new THREE.Color(0xfff0dc);
        m.emissiveIntensity = 2.5;
      }
    });
  };
  wallLamp(ROOM.xMax, -1.8, -Math.PI / 2);
  wallLamp(ROOM.xMax, 0.9, -Math.PI / 2);
  wallLamp(ROOM.xMin, ROOM.door.zMin - 0.6, Math.PI / 2);
  wallLamp(ROOM.xMin, ROOM.door.zMax + 0.6, Math.PI / 2);

  return { pendants };
}
