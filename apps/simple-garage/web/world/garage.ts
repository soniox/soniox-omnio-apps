// The garage: the room (PBR floor, painted brick walls, corrugated ceiling,
// the closed roller door, a window), its lights and colliders. The shelf and
// the furniture live in garage-shelf.ts and garage-props.ts; the textures and
// models in garage-assets.ts.
//
// Light: the HDRI (world.ts) gives the ambient light and reflections; on top,
// two soft shadow-casting spots over the car and one over the shelf (the
// ceiling strips' light), lights at the room's ends, warm pendants over the
// bench. Shadows are rendered on demand
// (world.ts), not every frame.
import * as THREE from "three";
import { type GarageAssets, metreUVs } from "./garage-assets.ts";
import { buildBin } from "./garage-bin.ts";
import { buildProps } from "./garage-props.ts";
import { buildShelf } from "./garage-shelf.ts";
import { SHELF } from "./garage-slots.ts";
import { contact, cyl, mat, type Ctx } from "./garage-util.ts";
import { rng } from "./kit.ts";
import { PLACES, ROOM } from "./layout.ts";

/** Each of the two spots over the car, in candela. */
const CAR_SPOT_CD = 26;

export function buildGarage(assets: GarageAssets): { object: THREE.Group; colliders: THREE.Box3[] } {
  const object = new THREE.Group();
  object.name = "garage";
  const ctx: Ctx = { g: object, cols: [], rand: rng(1964) };
  const { xMin, xMax, zMin, zMax, height: H, door } = ROOM;
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const T = 0.3; // wall thickness

  /** A box of size [w,h,d] standing on pos (bottom centre), with UVs in world metres so neighbouring slabs line up. */
  const slab = (size: [number, number, number], m: THREE.Material, pos: [number, number, number], o: { cast?: boolean; noGaze?: boolean } = {}) => {
    const geo = new THREE.BoxGeometry(...size);
    geo.translate(pos[0], pos[1] + size[1] / 2, pos[2]);
    metreUVs(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = o.cast ?? false;
    mesh.receiveShadow = true;
    if (o.noGaze) mesh.userData.noGaze = true;
    object.add(mesh);
    return mesh;
  };

  // ---- floor -----------------------------------------------------------
  const fw = xMax - xMin;
  const fd = zMax - zMin;
  const floorGeo = new THREE.PlaneGeometry(fw, fd);
  floorGeo.rotateX(-Math.PI / 2);
  floorGeo.translate((xMin + xMax) / 2, 0, (zMin + zMax) / 2);
  const floor = new THREE.Mesh(floorGeo, assets.pbr("floor", { repeat: [fw / 2.5, fd / 2.5], color: 0xb4b2ad, roughness: 1 }));
  floor.receiveShadow = true;
  object.add(floor);
  floorMarkings(object);

  // ---- walls -----------------------------------------------------------
  const brick = 1.2; // metres per repeat of the brick texture
  const wall = assets.pbr("brick", { repeat: [1 / brick, 1 / brick], color: 0xf1efe9, roughness: 1 });
  const dado = assets.pbr("brick", { repeat: [1 / brick, 1 / brick], color: 0x3e4c56, noColor: true, roughness: 0.75 });
  const dadoH = 1.05;
  const trim = mat(0xe0b323, 0.5, 0.1, { flatShading: false });
  const panel = (axis: "x" | "z", at: number, dir: 1 | -1, a0: number, a1: number, y0: number, y1: number, withDado: boolean) => {
    const len = a1 - a0;
    const mid = (a0 + a1) / 2;
    const size = (w: number, h: number, d: number): [number, number, number] => (axis === "x" ? [w, h, d] : [d, h, w]);
    const pos = (along: number, y: number, off: number): [number, number, number] => (axis === "x" ? [along, y, at + off] : [at + off, y, along]);
    slab(size(len, y1 - y0, T), wall, pos(mid, y0, (dir * T) / 2));
    if (withDado && y0 === 0) {
      slab(size(len, dadoH, 0.012), dado, pos(mid, 0, -dir * 0.006));
      slab(size(len, 0.03, 0.016), trim, pos(mid, dadoH, -dir * 0.008));
    }
  };
  // side walls (along X), full length
  panel("x", zMin, -1, xMin - T, xMax + T, 0, H, true);
  panel("x", zMax, 1, xMin - T, xMax + T, 0, H, true);
  ctx.cols.push(new THREE.Box3(V(xMin - T, 0, zMin - T), V(xMax + T, H, zMin)), new THREE.Box3(V(xMin - T, 0, zMax), V(xMax + T, H, zMax + T)));
  // front wall (+X) with a window
  const win = { z0: -1.2, z1: 0.3, y0: 1.3, y1: 2.5 };
  panel("z", xMax, 1, zMin, win.z0, 0, H, true);
  panel("z", xMax, 1, win.z1, zMax, 0, H, true);
  panel("z", xMax, 1, win.z0, win.z1, 0, win.y0, true);
  panel("z", xMax, 1, win.z0, win.z1, win.y1, H, false);
  ctx.cols.push(new THREE.Box3(V(xMax, 0, zMin), V(xMax + T, H, zMax)));
  windowIn(object, xMax, win);
  // back wall (-X) round the roller door, which is down
  panel("z", xMin, -1, zMin, door.zMin, 0, H, true);
  panel("z", xMin, -1, door.zMax, zMax, 0, H, true);
  panel("z", xMin, -1, door.zMin, door.zMax, door.height, H, false);
  ctx.cols.push(new THREE.Box3(V(xMin - T, 0, zMin), V(xMin, H, zMax)));
  rollerDoor(object, assets);

  // ---- ceiling and beams -------------------------------------------------
  const ceiling = assets.pbr("corrugated", { repeat: [1 / 1.2, 1 / 1.2], color: 0xd4d8dc, noColor: true, roughness: 0.85, metalness: 0.1 });
  slab([fw + 2 * T, 0.05, fd + 2 * T], ceiling, [0, H, 0], { noGaze: true });
  const beamPaint = new THREE.MeshStandardMaterial({ color: 0x39434c, roughness: 0.55, metalness: 0.4 });
  for (const x of [-4.8, -1.6, 1.6, 4.8]) {
    slab([0.012, 0.3, fd], beamPaint, [x, H - 0.3, 0], { noGaze: true });
    for (const y of [H - 0.3, H - 0.012]) slab([0.16, 0.012, fd], beamPaint, [x, y, 0], { noGaze: true });
  }
  cyl(object, 0.03, fw, mat(0x9aa0a6, 0.4, 0.8, { flatShading: false }), [0, H - 0.42, zMin + 0.35], { axis: "x", seg: 10 }).userData.noGaze = true; // conduit

  // ---- light fittings: LED strips on drop cables ---------------------------
  const housing = new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.35, metalness: 0.8 });
  const diffuser = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e6, emissiveIntensity: 6, roughness: 0.6 });
  const cable = mat(0x202224, 0.6, 0.3, { flatShading: false });
  const stripY = H - 0.55;
  const strip = (x: number, z: number, len: number, alongZ = false) => {
    const grp = new THREE.Group();
    grp.position.set(x, stripY, z);
    if (alongZ) grp.rotation.y = Math.PI / 2;
    object.add(grp);
    const body = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.16), housing);
    body.position.y = 0.025;
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.04, 0.12), diffuser);
    lens.rotation.x = Math.PI / 2;
    lens.position.y = -0.001;
    grp.add(body, lens);
    for (const dx of [-len / 2 + 0.2, len / 2 - 0.2]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, H - stripY - 0.05, 4), cable);
      c.position.set(dx, (H - stripY) / 2 + 0.02, 0);
      grp.add(c);
    }
    grp.traverse((o) => (o.userData.noGaze = true));
  };
  for (const z of [-1.45, 1.45]) for (const x of [-2.3, 0, 2.3]) strip(x, z, 2.0);
  strip((SHELF.xMin + SHELF.xMax) / 2, SHELF.zBack + SHELF.depth + 0.7, 2.6);
  strip(-4.6, 0, 2.4, true);
  strip(4.6, 0, 2.4, true);

  // ---- furniture -------------------------------------------------------
  buildShelf(ctx, assets);
  const { pendants } = buildProps(ctx, assets);
  buildBin(ctx);

  // ---- lights ---------------------------------------------------------
  // Intensities in candela, for a workshop lit to roughly 300-500 lux at the car with
  // toneMappingExposure 1. The HDRI (world.ts) adds the soft ambient and the reflections.

  // Under the two rows of strips over the car: a wide soft shadow-casting spot each, so the
  // car and the floor round it are lit evenly from above and the car shades the floor under
  // it. VSM shadows (world.ts): radius is the blur. Every light costs on every pixel: keep
  // the rig at six lights, four of them shadowed.
  const spot = (pos: [number, number, number], target: [number, number, number], intensity: number, angle: number, mapSize: number, blur: number) => {
    const s = new THREE.SpotLight(0xfff4e8, intensity, 0, angle, 1, 2);
    s.position.set(...pos);
    s.target.position.set(...target);
    s.castShadow = true;
    s.shadow.mapSize.set(mapSize, mapSize);
    s.shadow.camera.near = 0.5;
    s.shadow.camera.far = 6;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.01;
    s.shadow.radius = blur;
    s.shadow.blurSamples = 12;
    object.add(s, s.target);
    return s;
  };
  for (const z of [-1.45, 1.45]) spot([0, stripY - 0.03, z], [0, 0, z * 0.4], CAR_SPOT_CD, 1.25, 1024, 10);
  const shelfX = (SHELF.xMin + SHELF.xMax) / 2;
  spot([shelfX, stripY - 0.03, SHELF.zBack + SHELF.depth + 0.7], [shelfX, 0.7, SHELF.zBack], 9, 1.1, 1024, 8);

  // the strips at the ends of the room: no shadows
  for (const x of [-4.6, 4.6]) {
    const p = new THREE.PointLight(0xfff4e8, 4, 0, 2);
    p.position.set(x, stripY - 0.1, 0);
    object.add(p);
  }
  // the bench pendants: one warm spot between the two shades, down onto the bench, shadowed so
  // the top shades the shelf under it
  const bench = pendants[0].clone().lerp(pendants[pendants.length - 1], 0.5);
  const pendant = spot([bench.x, bench.y, bench.z], [bench.x, 0, bench.z], 4.5, 0.85, 512, 5);
  pendant.color.set(0xffdcb4);

  contact(ctx, xMin + 0.15, 0, 0.3, door.zMax - door.zMin, 0, 0.003);
  return { object, colliders: ctx.cols };
}

/** Yellow bay lines round PLACES.keepClear, as thin painted strips on the floor. */
function floorMarkings(parent: THREE.Object3D) {
  const paint = new THREE.MeshStandardMaterial({ color: 0xe0b323, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const { xMin, xMax, zMin, zMax } = PLACES.keepClear;
  const w = 0.07;
  const L = 0.9;
  const line = (x: number, z: number, lx: number, lz: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(lx, lz), paint);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.002, z);
    m.receiveShadow = true;
    m.userData.noGaze = true;
    parent.add(m);
  };
  for (const [cx, sx] of [[xMin, 1], [xMax, -1]] as const) {
    for (const [cz, sz] of [[zMin, 1], [zMax, -1]] as const) {
      line(cx + (sx * L) / 2, cz + (sz * w) / 2, L, w);
      line(cx + (sx * w) / 2, cz + (sz * L) / 2, w, L);
    }
  }
}

/** A steel-framed window in the front wall: bright frosted glass and mullions. */
function windowIn(parent: THREE.Object3D, wallX: number, w: { z0: number; z1: number; y0: number; y1: number }) {
  const glass = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xe4edf5, emissiveIntensity: 2.2, roughness: 0.2 });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w.z1 - w.z0, w.y1 - w.y0), glass);
  pane.rotation.y = -Math.PI / 2;
  pane.position.set(wallX + 0.15, (w.y0 + w.y1) / 2, (w.z0 + w.z1) / 2);
  pane.userData.noGaze = true;
  parent.add(pane);
  const frame = new THREE.MeshStandardMaterial({ color: 0x2b3137, roughness: 0.45, metalness: 0.6 });
  const bar = (size: [number, number, number], pos: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...size), frame);
    m.position.set(...pos);
    m.castShadow = true;
    parent.add(m);
  };
  const zc = (w.z0 + w.z1) / 2;
  const yc = (w.y0 + w.y1) / 2;
  for (const y of [w.y0, yc, w.y1]) bar([0.08, 0.05, w.z1 - w.z0], [wallX + 0.1, y, zc]);
  for (const z of [w.z0, zc, w.z1]) bar([0.08, w.y1 - w.y0, 0.05], [wallX + 0.1, yc, z]);
  bar([0.22, 0.04, w.z1 - w.z0 + 0.1], [wallX - 0.08, w.y0 - 0.02, zc]); // sill
}

/** The roller door, down: a ribbed steel curtain in the opening, its guides and the drum box above. */
function rollerDoor(parent: THREE.Object3D, assets: GarageAssets) {
  const { xMin, door } = ROOM;
  const width = door.zMax - door.zMin;
  const curtainMat = assets.pbr("corrugated", { repeat: [1, 1], color: 0xa9b1b8, roughness: 0.7, metalness: 0.6 });
  for (const m of [curtainMat.normalMap, curtainMat.roughnessMap, curtainMat.map]) {
    if (!m) continue;
    m.rotation = Math.PI / 2; // ribs across
    m.repeat.set(door.height / 1.2, width / 1.2);
  }
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(width, door.height), curtainMat);
  curtain.rotation.y = Math.PI / 2;
  curtain.position.set(xMin - 0.12, door.height / 2, (door.zMin + door.zMax) / 2);
  curtain.receiveShadow = true;
  curtain.name = "door-curtain"; // arrival.ts rolls it up and down
  parent.add(curtain);
  const steel = new THREE.MeshStandardMaterial({ color: 0x48525b, roughness: 0.45, metalness: 0.7 });
  const hazard = new THREE.MeshStandardMaterial({ color: 0xe0b323, roughness: 0.5 });
  const add = (size: [number, number, number], pos: [number, number, number], m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
    b.position.set(...pos);
    b.castShadow = b.receiveShadow = true;
    parent.add(b);
    return b;
  };
  for (const z of [door.zMin, door.zMax]) {
    add([0.12, door.height, 0.1], [xMin + 0.04, door.height / 2, z + (z < 0 ? 0.05 : -0.05)], steel);
    add([0.02, 1.0, 0.1], [xMin + 0.105, 0.5, z + (z < 0 ? 0.05 : -0.05)], hazard);
  }
  add([0.12, 0.08, width], [xMin + 0.0, 0.04, (door.zMin + door.zMax) / 2], steel).name = "door-rail"; // bottom rail of the curtain
  add([0.45, 0.45, width + 0.3], [xMin + 0.22, door.height + 0.2, (door.zMin + door.zMax) / 2], steel); // drum box
}
