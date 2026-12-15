// The spares on the shelf are the real parts (web/world/stock.ts, spares.glb):
// each stands on its own board, inside its bay, under the board above, clear of
// its neighbours, with its tag in front of it inside the board's front edge.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { GLTFLoader, type GLTFLoaderPlugin } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { SHELF_BOXES, spareKind, spareOf } from "../shared/spares.ts";
import type { GarageAssets } from "../web/world/garage-assets.ts";
import { SHELF } from "../web/world/garage-slots.ts";
import { createStock } from "../web/world/stock.ts";

const file = readFileSync(new URL("../web/assets/spares.glb", import.meta.url));
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for (const name of ["EXT_texture_webp", "EXT_texture_avif", "KHR_texture_basisu", "sg_no_textures"]) {
  loader.register(() => ({ name, loadTexture: () => Promise.resolve(null) }) as unknown as GLTFLoaderPlugin);
}
const gltf = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, "");
const spares = new Map<string, THREE.Object3D>();
for (const child of gltf.scene.children) {
  const name = String(child.userData.name ?? child.name);
  if (name.startsWith("spare:")) spares.set(name.slice("spare:".length), child);
}

const assets = { props: new Map(), spares, env: new THREE.DataTexture(), pbr: () => new THREE.MeshStandardMaterial() } as unknown as GarageAssets;
const stock = createStock(assets);
stock.set([...SHELF_BOXES]);
stock.object.updateMatrixWorld(true);

const onShelf = SHELF_BOXES.filter((b) => b.place.on === "shelf");
const bounds = new Map(onShelf.map((b) => [b.id, new THREE.Box3().setFromObject(stock.boxes.get(b.id)!)]));

test("spares.glb has the headlamp, mirror and disc the shelf shows", () => {
  for (const kind of ["headlamp", "mirror", "disc"]) assert.ok(spares.has(kind), `spare:${kind}`);
  for (const box of onShelf) assert.notEqual(spareKind(spareOf(box.partNumber)!), "wheel");
});

test("every part stands on its board, inside its bay and under the board above", () => {
  for (const box of onShelf) {
    if (box.place.on !== "shelf") continue;
    const b = bounds.get(box.id)!;
    const { rack, level } = box.place;
    const bayMin = SHELF.xMin + (rack - 1) * SHELF.bayW + SHELF.post / 2;
    const bayMax = bayMin + SHELF.bayW - SHELF.post;
    // on top of the racking a part may reach over the posts (the rear wing, 1.35 m): nothing stands above it
    const over = level === 4 ? 0.08 : 0;
    assert.ok(b.min.x >= bayMin - over && b.max.x <= bayMax + over, `${box.id}: x ${b.min.x.toFixed(3)}..${b.max.x.toFixed(3)} outside its bay ${bayMin.toFixed(3)}..${bayMax.toFixed(3)}`);
    assert.ok(Math.abs(b.min.y - SHELF.levelY[level]) < 0.005, `${box.id}: stands at ${b.min.y.toFixed(3)}, the board at ${SHELF.levelY[level]}`);
    if (level < 4) assert.ok(b.max.y < SHELF.levelY[level + 1] - 0.05, `${box.id}: ${b.max.y.toFixed(3)} high, the board above at ${SHELF.levelY[level + 1]}`);
    assert.ok(b.min.z > SHELF.zBack && b.max.z < SHELF.zBack + SHELF.depth, `${box.id}: z ${b.min.z.toFixed(3)}..${b.max.z.toFixed(3)} off the board`);
  }
});

test("parts side by side do not touch", () => {
  for (const a of onShelf) {
    for (const b of onShelf) {
      if (a.id >= b.id) continue;
      assert.ok(!bounds.get(a.id)!.intersectsBox(bounds.get(b.id)!), `${a.id} and ${b.id} overlap`);
    }
  }
});

test("every part's tag faces the room, readable from standing", () => {
  for (const box of onShelf) {
    const label = stock.labels.get(box.id)!;
    const n = new THREE.Vector3(0, 0, 1).transformDirection(label.matrixWorld);
    assert.ok(n.z > 0.8 && n.y > 0.1, `${box.id}: tag faces ${n.toArray().map((v) => v.toFixed(2))}`);
  }
});
