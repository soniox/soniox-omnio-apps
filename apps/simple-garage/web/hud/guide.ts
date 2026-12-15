// The assistant's pointers in the HUD: a pulsing ring on a part or box it
// pointed at, or an arrow at the edge of the view towards it when it is out of
// view. Positioned imperatively every frame, like overlay.ts.
import * as THREE from "three";
import type { HudBridge, PointTarget } from "../voice/bridge.ts";
import type { World } from "../world/world.ts";
import type { Perception } from "./perception.ts";

// ── Pure geometry ──────────────────────────────────────────────────────────

/**
 * Where an arrow towards a point outside the view goes: on the rectangle
 * inset by `inset` from the view's edges, along the direction (dx, dy) from
 * the centre (screen axes: +x right, +y down). `angle` is that direction in
 * radians, for rotating the arrow.
 */
export function edgePoint(dx: number, dy: number, width: number, height: number, inset: number): { x: number; y: number; angle: number } {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) dx = 1;
  const hw = Math.max(1, width / 2 - inset);
  const hh = Math.max(1, height / 2 - inset);
  const t = Math.min(hw / Math.max(1e-9, Math.abs(dx)), hh / Math.max(1e-9, Math.abs(dy)));
  return { x: width / 2 + dx * t, y: height / 2 + dy * t, angle: Math.atan2(dy, dx) };
}

/** Which way to look, from the technician: no distance (a number of metres helps nobody find a box; the tools' place words do). */
export type Bearing = { turn: "ahead" | "left" | "right" | "behind"; level: "up" | "down" | "level" };

/** Which way a point is, from its position in camera space (camera looks along -Z, +X right, +Y up). */
export function bearingOf(c: { x: number; y: number; z: number }): Bearing {
  const ahead = -c.z;
  const horizontal = Math.hypot(c.x, ahead);
  const yaw = THREE.MathUtils.radToDeg(Math.atan2(c.x, ahead));
  const pitch = THREE.MathUtils.radToDeg(Math.atan2(c.y, horizontal));
  const turn = Math.abs(yaw) <= 30 ? "ahead" : Math.abs(yaw) >= 125 ? "behind" : yaw > 0 ? "right" : "left";
  const level = pitch > 25 ? "up" : pitch < -25 ? "down" : "level";
  return { turn, level };
}

export function bearingText(b: Bearing): string {
  const turn = b.turn === "ahead" ? "ahead" : b.turn === "behind" ? "behind you" : `to your ${b.turn}`;
  const level = b.level === "up" ? ", high up" : b.level === "down" ? ", low down" : "";
  return `${turn}${level}`;
}

// ── Where a target is ──────────────────────────────────────────────────────

const centreCache = new Map<string, { at: number; point: THREE.Vector3 }>();
const tmpBox = new THREE.Box3();

/** The world point to mark for a target; null when it does not exist (an unknown part, a box not on the shelf). */
export function targetPoint(world: World, target: PointTarget): THREE.Vector3 | null {
  if (target.kind === "part") {
    const object = world.parts.get(target.partId);
    if (!object) return null;
    // The part's middle (a part off the car: its place, the outline).
    const key = `part:${target.partId}`;
    const cached = centreCache.get(key);
    const now = performance.now();
    if (cached && now - cached.at < 1000) return cached.point.clone();
    object.updateWorldMatrix(true, true);
    const point = tmpBox.setFromObject(object).getCenter(new THREE.Vector3());
    centreCache.set(key, { at: now, point });
    return point.clone();
  }
  // a spare taken from its place: the spare itself (its tag stays on the shelf)
  const label = world.itemObject(target.boxId) ?? world.stockLabels.get(target.boxId) ?? world.stock.get(target.boxId);
  return label ? label.getWorldPosition(new THREE.Vector3()) : null;
}

export type Located = Bearing & { inView: boolean; x: number; y: number; edge: { x: number; y: number; angle: number } | null };

const tmp = new THREE.Vector3();

/** Where a world point is on the screen (or which edge an arrow to it goes on), and which way it is. */
export function locate(world: World, point: THREE.Vector3, width: number, height: number, inset: number): Located {
  const { camera } = world;
  camera.updateMatrixWorld();
  const c = tmp.copy(point).applyMatrix4(camera.matrixWorldInverse);
  const bearing = bearingOf(c);
  const cx = c.x;
  const cy = c.y;
  const inFront = c.z < -0.05;
  let x = NaN;
  let y = NaN;
  let inView = false;
  if (inFront) {
    const ndc = tmp.copy(point).project(camera);
    x = ((ndc.x + 1) / 2) * width;
    y = ((1 - ndc.y) / 2) * height;
    inView = x >= inset && x <= width - inset && y >= inset && y <= height - inset;
  }
  // Out of view: an arrow at the edge, along the direction of the point in camera space.
  // Behind the technician, the way to turn matters more than up or down.
  let dx = cx;
  if (!inFront) dx = (cx < 0 ? -1 : 1) * Math.max(Math.abs(cx), Math.abs(cy) * 2, 0.1);
  const edge = inView ? null : edgePoint(dx, -cy, width, height, inset);
  return { ...bearing, inView, x, y, edge };
}

// ── Drawing ────────────────────────────────────────────────────────────────

type Node = { root: HTMLElement; label: HTMLElement; arrow: HTMLElement };

export function createGuide(parent: HTMLElement, world: World, perception: Perception, bridge: HudBridge): () => void {
  const layer = document.createElement("div");
  layer.className = "hud-guide";
  parent.appendChild(layer);
  const nodes: Node[] = [];
  const node = (i: number): Node => {
    while (nodes.length <= i) {
      const root = document.createElement("div");
      root.className = "hud-point";
      const arrow = document.createElement("i");
      arrow.className = "hud-point-arrow";
      const label = document.createElement("span");
      label.className = "hud-point-label";
      root.append(arrow, label);
      layer.appendChild(root);
      nodes.push({ root, label, arrow });
    }
    return nodes[i];
  };

  const off = perception.onUpdate(() => {
    const { width, height, scale } = perception.state;
    const inset = 40 * scale;
    let shown = 0;
    for (const pointer of bridge.pointers) {
      const point = targetPoint(world, pointer.target);
      if (!point) continue;
      const at = locate(world, point, width, height, inset);
      const n = node(shown++);
      n.root.hidden = false;
      n.root.classList.toggle("edge", !at.inView);
      if (n.label.textContent !== pointer.label) n.label.textContent = pointer.label;
      if (at.inView) {
        n.root.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
        n.arrow.style.transform = "";
      } else if (at.edge) {
        n.root.style.transform = `translate3d(${at.edge.x.toFixed(1)}px, ${at.edge.y.toFixed(1)}px, 0)`;
        n.arrow.style.transform = `rotate(${at.edge.angle.toFixed(3)}rad)`;
        // The label sits on the inner side of the arrow, so it stays on screen.
        n.root.dataset.side = at.edge.x > width / 2 ? "left" : "right";
      }
    }
    for (let i = shown; i < nodes.length; i++) nodes[i].root.hidden = true;
  });

  return () => {
    off();
    layer.remove();
  };
}
