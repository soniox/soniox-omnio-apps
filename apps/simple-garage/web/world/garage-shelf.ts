// The parts shelf: three Poly Haven steel racks along the left wall (see
// garage-slots.ts; the cartons and wheels are stock.ts), the sign above, and the
// wheel stand right of the racking, where the spare wheels stand upright.
import * as THREE from "three";
import type { GarageAssets } from "./garage-assets.ts";
import { placeProp } from "./garage-assets.ts";
import { box, canvas, contact, cyl, solid, type Ctx } from "./garage-util.ts";
import { SHELF, standX, WHEEL_STAND } from "./garage-slots.ts";

/** The rack model's own size (metres): width along the wall, depth. */
const RACK = { w: 0.915, d: 0.6 } as const;

export function buildShelf(ctx: Ctx, assets: GarageAssets) {
  const { g } = ctx;
  const { xMin, xMax, zBack, depth, height, bays, bayW } = SHELF;
  const zc = zBack + depth / 2;

  for (let b = 0; b < bays; b++) {
    placeProp(assets, g, "rack", [xMin + (b + 0.5) * bayW, 0, zc], 0, [bayW / RACK.w, 1, depth / RACK.d]);
  }

  // The sign above the racking.
  const sign = canvas(512, 128, (c) => {
    c.fillStyle = "#1d2a36";
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = "#e8b923";
    c.fillRect(0, 112, 512, 16);
    c.fillStyle = "#f0ece0";
    c.font = "bold 58px 'DejaVu Sans', Arial, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("PARTS STORE", 256, 58);
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0x1d2a36, roughness: 0.5, metalness: 0.4 });
  const signMesh = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.02), [edge, edge, edge, edge, new THREE.MeshStandardMaterial({ map: sign, roughness: 0.35, metalness: 0.1 }), edge]);
  signMesh.position.set((xMin + xMax) / 2, 2.45, zBack + 0.012);
  signMesh.castShadow = true;
  g.add(signMesh);

  // A collider for the racking.
  solid(ctx, (xMin + xMax) / 2, zc, xMax - xMin + 0.06, depth, height);
  contact(ctx, (xMin + xMax) / 2, zc + 0.05, xMax - xMin, depth * 0.9);

  buildWheelStand(ctx);
}

/**
 * The wheel stand: two cradle rails on the floor that the wheels rest between,
 * an end frame at each end, a back rail at hip height. Nothing of it stands in
 * front of a tread, so the labels stay in view.
 */
function buildWheelStand(ctx: Ctx) {
  const { g } = ctx;
  const { z, railHalfGap, railTop, count } = WHEEL_STAND;
  const paint = new THREE.MeshStandardMaterial({ color: 0x2d5b86, roughness: 0.5, metalness: 0.45 });
  const tube = 0.0175;
  const x0 = standX(1) - 0.3;
  const x1 = standX(count) + 0.3;
  const len = x1 - x0;
  const xc = (x0 + x1) / 2;
  const back = z - 0.3;
  const front = z + 0.3;
  const group = new THREE.Group();
  group.name = "wheel-stand";
  // the cradle rails and the floor bars front and back
  for (const rz of [z - railHalfGap, z + railHalfGap]) cyl(group, tube, len, paint, [xc, railTop - tube, rz], { axis: "x", seg: 12, cast: true });
  for (const rz of [back, front]) box(group, [len, 0.03, 0.04], paint, [xc, 0, rz], 0, true);
  // the end frames: a foot along z, a tall post at the back, a short one at the front, a brace
  for (const ex of [x0, x1]) {
    box(group, [0.04, 0.03, front - back + 0.04], paint, [ex, 0, z], 0, true);
    box(group, [0.035, 0.76, 0.035], paint, [ex, 0, back], 0, true);
    box(group, [0.035, 0.18, 0.035], paint, [ex, 0, front], 0, true);
    const brace = box(group, [0.025, 0.025, Math.hypot(0.6, 0.55)], paint, [ex, 0.36, z], 0, true);
    brace.rotation.x = Math.atan2(0.55, 0.6);
  }
  // the back rail at hip height, behind the wheels
  cyl(group, tube, len, paint, [xc, 0.74, back], { axis: "x", seg: 12, cast: true });
  g.add(group);

  solid(ctx, xc, (SHELF.zBack + front + 0.08) / 2, len + 0.04, front + 0.08 - SHELF.zBack, 0.85);
  contact(ctx, xc, z, len, front - back + 0.1);
}
