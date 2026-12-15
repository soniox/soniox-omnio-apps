// Walking round the car (web/world/controls.ts walkStep): the floor is flat,
// the car's footprint (CAR_DIMS) is a collider the body cannot enter, and
// walking into it at an angle slides along it at walking pace.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { walkStep } from "../web/world/controls.ts";
import { CAR_DIMS, EYE_HEIGHT } from "../web/world/layout.ts";

const BODY_RADIUS = 0.28; // controls.ts
const STRIDE = 1.9 / 60; // walking speed at 60 frames a second
const half = CAR_DIMS.width / 2;
/** The car as loadCar makes its collider: its footprint, from the floor to the roof. */
const car = new THREE.Box3(new THREE.Vector3(CAR_DIMS.tailX + 0.1, 0, -half), new THREE.Vector3(CAR_DIMS.noseX - 0.1, CAR_DIMS.roofY, half));
const colliders = [car];

/** Walk `frames` strides in direction `angle` (rad, 0 = +X) from (x, z). */
function walk(x: number, z: number, angle: number, frames: number) {
  const p = { x, y: EYE_HEIGHT, z };
  const path: { x: number; z: number }[] = [];
  for (let i = 0; i < frames; i++) {
    walkStep(p, Math.cos(angle) * STRIDE, Math.sin(angle) * STRIDE, colliders);
    path.push({ x: p.x, z: p.z });
  }
  return { p, path };
}

const inside = (x: number, z: number) => x > car.min.x - BODY_RADIUS + 1e-6 && x < car.max.x + BODY_RADIUS - 1e-6 && z > car.min.z - BODY_RADIUS + 1e-6 && z < car.max.z + BODY_RADIUS - 1e-6;

test("walking straight at the car's side stops the body at its footprint", () => {
  const { p, path } = walk(0, -half - 2, Math.PI / 2, 180);
  assert.ok(path.every((q) => !inside(q.x, q.z)), "never inside the car");
  assert.ok(Math.abs(p.z - (car.min.z - BODY_RADIUS)) < 1e-6, `stopped against the side, z ${p.z.toFixed(3)}`);
  assert.ok(Math.abs(p.x) < 1e-6, "head-on: no sliding");
});

test("walking at the car's nose and tail stops there too", () => {
  assert.ok(Math.abs(walk(CAR_DIMS.noseX + 2, 0, Math.PI, 180).p.x - (car.max.x + BODY_RADIUS)) < 1e-6);
  assert.ok(Math.abs(walk(CAR_DIMS.tailX - 2, 0, 0, 180).p.x - (car.min.x - BODY_RADIUS)) < 1e-6);
});

test("walking into the car's side at an angle slides along it at walking pace", () => {
  // 45° at the left side, heading towards the front
  const { p, path } = walk(-1, -half - 1, Math.PI / 4, 60);
  assert.ok(path.every((q) => !inside(q.x, q.z)), "never inside the car");
  assert.ok(Math.abs(p.z - (car.min.z - BODY_RADIUS)) < 1e-6, "along the side");
  // once against the side, each stride is a full stride along it
  const last = path.slice(-20);
  for (let i = 1; i < last.length; i++) assert.ok(Math.abs(last[i].x - last[i - 1].x - STRIDE) < 1e-6, `stride ${i}: ${(last[i].x - last[i - 1].x).toFixed(4)}`);
});

test("sliding along the side carries the body past the corner and round the car", () => {
  // along the right side towards the tail at a slight angle in, then on past the tail
  const { p, path } = walk(CAR_DIMS.noseX - 0.5, half + 0.6, Math.PI - 0.4, 260);
  assert.ok(path.every((q) => !inside(q.x, q.z)), "never inside the car");
  assert.ok(p.x < car.min.x - BODY_RADIUS + 0.01, `got past the tail, x ${p.x.toFixed(2)}`);
});

test("a full lap round the car never enters it", () => {
  const corners: [number, number][] = [
    [CAR_DIMS.noseX + 0.8, -half - 0.8],
    [CAR_DIMS.noseX + 0.8, half + 0.8],
    [CAR_DIMS.tailX - 0.8, half + 0.8],
    [CAR_DIMS.tailX - 0.8, -half - 0.8],
  ];
  const p = { x: corners[3][0], y: EYE_HEIGHT, z: corners[3][1] };
  for (const [tx, tz] of corners) {
    for (let i = 0; i < 1000 && Math.hypot(tx - p.x, tz - p.z) > STRIDE; i++) {
      const a = Math.atan2(tz - p.z, tx - p.x);
      walkStep(p, Math.cos(a) * STRIDE, Math.sin(a) * STRIDE, colliders);
      assert.ok(!inside(p.x, p.z), `inside the car at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`);
    }
    assert.ok(Math.hypot(tx - p.x, tz - p.z) <= STRIDE + 1e-6, `reached ${tx}, ${tz}`);
  }
});
