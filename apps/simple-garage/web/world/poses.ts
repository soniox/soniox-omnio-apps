// Named viewpoints, for `?pose=<name>` in the URL (screenshots, checking the
// model) and as the place the technician starts. `?pose=x,y,z,tx,ty,tz` gives
// any other one: where the eyes are, and what they look at.
import type { Pose } from "./controls.ts";
import { CAR_DIMS as CAR, CROUCH_HEIGHT as CROUCH, EYE_HEIGHT as EYE } from "./layout.ts";

export const POSES: Record<string, Pose> = {
  start: { position: [3.8, EYE, -2.8], target: [1.0, 0.9, -0.3] },
  overview: { position: [5.2, 3.2, -3.9], target: [0, 0.8, 0] },
  "overview-rear": { position: [-5.0, 3.0, 3.7], target: [0, 0.8, 0] },
  front: { position: [4.4, EYE, 0], target: [1.8, 0.9, 0] },
  "front-left": { position: [3.6, EYE, -2.3], target: [1.4, 0.9, -0.6] },
  "front-right": { position: [3.6, EYE, 2.3], target: [1.4, 0.9, 0.6] },
  left: { position: [0, EYE, -3.4], target: [0, 0.9, 0] },
  right: { position: [0, EYE, 3.4], target: [0, 0.9, 0] },
  rear: { position: [-5.3, EYE, 0], target: [-1.6, 0.9, 0] },
  "rear-left": { position: [-3.4, EYE, -2.4], target: [-1.3, 0.9, -0.6] },
  // the classic job's four faults (`?faults=classic`), one at each corner: the right mirror (and its
  // shards), the rear-left wheel, the front-left headlamp, the front-right brake disc (crouching, through the spokes)
  "mirror-right": { position: [1.0, EYE, 2.3], target: [0.34, 1.3, 1.05] },
  "shards-right": { position: [1.3, EYE, 2.4], target: [0.36, 0.0, 1.22] },
  "wheel-rear-left": { position: [-0.8, 1.3, -2.3], target: [-1.4, 0.75, -1.0] },
  "wheel-rear-left-low": { position: [-0.4, 0.6, -2.0], target: [-1.4, 0.65, -1.0] },
  "headlamp-front-left": { position: [CAR.noseX + 1.2, EYE - 0.3, -CAR.width / 2 - 0.9], target: [CAR.noseX - 0.25, 0.7, -CAR.width / 2 + 0.25] },
  "disc-front-right": { position: [CAR.frontAxleX + 0.1, CROUCH, CAR.width / 2 + 0.9], target: [CAR.frontAxleX, CAR.wheelRadius, CAR.wheelZ] },
  shelf: { position: [-2.4, EYE, -2.2], target: [-2.4, 1.2, -4.3] },
  "shelf-bay1": { position: [-3.75, 1.2, -3.0], target: [-3.75, 0.6, -4.3] },
  "shelf-bay2": { position: [-2.5, 1.2, -3.0], target: [-2.5, 1.15, -4.3] },
  "shelf-bay3": { position: [-1.25, 1.2, -3.0], target: [-1.25, 0.8, -4.3] },
  "wheel-stand": { position: [0.3, EYE - 0.1, -2.6], target: [0.3, 0.5, -4.0] },
};

export function poseFromQuery(search: string): Pose | null {
  const value = new URLSearchParams(search).get("pose");
  if (!value) return null;
  if (POSES[value]) return POSES[value];
  const n = value.split(",").map(Number);
  if (n.length === 6 && n.every(Number.isFinite)) return { position: [n[0], n[1], n[2]], target: [n[3], n[4], n[5]] };
  return null;
}
