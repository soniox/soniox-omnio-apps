// The car (web/assets/car.glb, loaded the way the seam web/world/car/index.ts
// loads it, without textures) and the registry must agree: every registry part
// is one object, every part that can be faulty (a candidate) has a repaired
// version, nothing on the car carries a part number, and nothing is tagged twice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { CANDIDATES, CAR_PARTS, isPartId, MAX_PER_KIND } from "../shared/parts.ts";
import { oneMisreadApart, SHELF_BOXES, spareKind, SPARES, spareOf } from "../shared/spares.ts";
import { parseCar } from "../web/world/car/glb.ts";
import { SHELF, stockPlace, WHEEL_STAND } from "../web/world/garage-slots.ts";
import { ROOM } from "../web/world/layout.ts";

const file = readFileSync(new URL("../web/assets/car.glb", import.meta.url));
const car = (await parseCar(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, { textures: false })).object;
car.updateMatrixWorld(true);

const objects = new Map<string, THREE.Object3D[]>();
const repairs = new Map<string, THREE.Object3D[]>();
const debris = new Map<string, THREE.Object3D[]>();
const add = (map: Map<string, THREE.Object3D[]>, id: string, o: THREE.Object3D) => map.set(id, [...(map.get(id) ?? []), o]);
car.traverse((o) => {
  const { partId, repairedFor, debrisOf } = o.userData;
  for (const id of [partId, repairedFor, debrisOf]) if (id !== undefined) assert.ok(isPartId(id), `unknown id "${id}"`);
  if (partId) add(objects, partId, o);
  if (repairedFor) add(repairs, repairedFor, o);
  if (debrisOf) add(debris, debrisOf, o);
});

const meshesIn = (o: THREE.Object3D) => {
  let n = 0;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) n++;
  });
  return n;
};

test("every part is modelled once, with meshes, not nested in another part", () => {
  for (const def of CAR_PARTS) {
    const found = objects.get(def.id) ?? [];
    assert.equal(found.length, 1, `${def.id}: expected exactly one object tagged with part(), found ${found.length}`);
    assert.ok(meshesIn(found[0]) > 0, `${def.id}: has no mesh`);
    for (let o = found[0].parent; o; o = o.parent) assert.equal(o.userData.partId, undefined, `${def.id} is inside ${o.userData.partId}`);
  }
});

test("twenty-one candidates, each with one repaired version and debris only of its own", () => {
  assert.equal(CANDIDATES.length, 21);
  for (const def of CAR_PARTS) {
    const found = repairs.get(def.id) ?? [];
    if (!def.kind) {
      assert.equal(found.length, 0, `${def.id} is not faulty but has a repaired version`);
      assert.equal(debris.get(def.id)?.length ?? 0, 0, `${def.id} is not faulty but has debris`);
      continue;
    }
    assert.equal(found.length, 1, `${def.id}: expected exactly one repaired() object, found ${found.length}`);
    assert.ok(meshesIn(found[0]) > 0, `${def.id}: repaired version has no mesh`);
    found[0].traverse((o) => {
      assert.equal(o.userData.partId, undefined, `${def.id}: the repaired version must not contain a part`);
    });
  }
});

test("nothing on the car carries a part number: no markings, no marking spots", () => {
  car.traverse((o) => {
    assert.notEqual(o.userData.sg_tag, "plate", `${o.userData.name ?? o.name}: a part-number spot`);
    assert.ok(!/^plate/.test(o.userData.name ?? o.name), `${o.userData.name ?? o.name}: a part-number marking`);
  });
});

test("the parts are where their names say (+X the front, +Z the car's right)", () => {
  const centre = (id: string) => new THREE.Box3().setFromObject(objects.get(id)![0]).getCenter(new THREE.Vector3());
  for (const def of CAR_PARTS) {
    const c = centre(def.id);
    if (/left/.test(def.id)) assert.ok(c.z < -0.3, `${def.id} on the left: z ${c.z.toFixed(2)}`);
    if (/right/.test(def.id)) assert.ok(c.z > 0.3, `${def.id} on the right: z ${c.z.toFixed(2)}`);
    if (/front/.test(def.id) && !/door_handle/.test(def.id)) assert.ok(c.x > 0.6, `${def.id} at the front: x ${c.x.toFixed(2)}`);
    if (/rear|taillight/.test(def.id) && !/door_handle/.test(def.id)) assert.ok(c.x < -0.6, `${def.id} at the rear: x ${c.x.toFixed(2)}`);
  }
  assert.ok(centre("door_handle_front_left").x > centre("door_handle_rear_left").x, "the front handle ahead of the rear");
  assert.ok(centre("grille").x > 1.9 && Math.abs(centre("grille").z) < 0.2, "the grille at the front, in the middle");
  assert.ok(centre("exhaust").x < -1.6 && centre("exhaust").y < 0.45, "the exhaust low at the back");
  assert.ok(centre("mirror_right").z > 0.8 && centre("mirror_left").z < -0.8);
  assert.ok(centre("wheel_rear_left").z < 0 && centre("wheel_rear_left").x < 0);
  const lamp = centre("headlamp_front_left");
  assert.ok(lamp.x > 1.4 && lamp.z < -0.3, "the headlamp is at the front left");
  assert.ok(centre("headlamp_front_right").z > 0.3, "its sound twin at the front right");
  const disc = centre("brake_disc_front_right");
  const wheel = centre("wheel_front_right");
  assert.ok(disc.z > 0.5 && Math.hypot(disc.x - wheel.x, disc.y - wheel.y) < 0.15, "the disc sits behind the front-right wheel");
  assert.ok(disc.z < wheel.z + 0.05, "inboard of the wheel's centre");
});

test("floor debris lies on the floor (the mirror's shards, the headlamp's glass)", () => {
  for (const [id, list] of debris) {
    for (const o of list) {
      if (o.userData.sg_ground !== "floor") continue;
      const box = new THREE.Box3().setFromObject(o);
      const c = box.getCenter(new THREE.Vector3());
      assert.ok(Math.abs(box.min.y) < 0.01, `${id}: debris at ${box.min.y.toFixed(3)} by (${c.x.toFixed(2)}, ${c.z.toFixed(2)}), the floor at 0`);
    }
  }
});

test("spares: every candidate's spare is there, as many as a job can need, with one or two look-alikes of its kind", () => {
  for (const fault of CANDIDATES) {
    const right = SHELF_BOXES.filter((b) => b.partNumber === fault.serial);
    const sharing = CANDIDATES.filter((c) => c.serial === fault.serial).length;
    assert.equal(right.length, Math.min(MAX_PER_KIND, sharing), `${fault.id}: ${right.length} of ${fault.serial}`);
    assert.equal(spareOf(fault.serial)?.kind, fault.kind, `${fault.serial} is a ${fault.kind}`);
    const others = SPARES.filter((s) => s.kind === fault.kind && oneMisreadApart(s.partNumber, fault.serial));
    // the rear wing has none: it is the only part that fits on top of the middle rack, under the sign
    if (fault.id === "wing_rear") assert.equal(others.length, 0, "the rear wing: no look-alike");
    else assert.ok(others.length >= 1 && others.length <= 2, `${fault.id}: ${others.length} look-alikes`);
  }
  for (const spare of SPARES) assert.ok(SHELF_BOXES.some((b) => b.partNumber === spare.partNumber), `${spare.partNumber}: a box`);
  for (const box of SHELF_BOXES) {
    const spare = spareOf(box.partNumber);
    assert.ok(spare, `${box.id}: unknown part number`);
    assert.equal(box.place.on === "stand", spareKind(spare) === "wheel", `${box.id}: wheels in the stand, cartons on the shelf`);
  }
  assert.equal(new Set(SHELF_BOXES.map((b) => JSON.stringify(b.place))).size, SHELF_BOXES.length, "one box per place");
});

test("the wheel stand stands clear of the racking: no wheel reaches into a rack", () => {
  const r = 0.4; // a little more than the car's wheel radius
  const tyre = 0.3;
  const rack = new THREE.Box3(new THREE.Vector3(SHELF.xMin - 0.03, 0, SHELF.zBack), new THREE.Vector3(SHELF.xMax + 0.03, SHELF.height, SHELF.zBack + SHELF.depth));
  for (const box of SHELF_BOXES.filter((b) => b.place.on === "stand")) {
    const at = stockPlace(box.place).position;
    const wheel = new THREE.Box3(new THREE.Vector3(at.x - tyre / 2, 0, at.z - r), new THREE.Vector3(at.x + tyre / 2, 2 * r + 0.05, at.z + r));
    assert.ok(!wheel.intersectsBox(rack), `${box.id} intersects the racking`);
    assert.ok(wheel.min.z > ROOM.zMin, `${box.id} is in the wall`);
  }
  assert.ok(WHEEL_STAND.pitch > 0.3, "wheels side by side do not touch");
});
