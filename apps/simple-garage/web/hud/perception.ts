// What the glasses see: the part or box in focus (through HudCore) and where
// it is on screen, the spares whose tags are in view, the fixed parts in view.
// Runs from world.onFrame; the heavy part (visibility, line of sight) at about
// 10 Hz, projection and gaze every frame. No React. The glasses read no numbers:
// the part numbers are on the tag cards, for the technician's own eyes.
import * as THREE from "three";
import { getPart, type PartId } from "../../shared/parts.ts";
import { type SpareLook, spareLook, spareOf } from "../../shared/spares.ts";
import type { World } from "../world/world.ts";
import { type BoxLocation, focusInfo, type FocusInfo, HudCore, type HudEvent } from "./core.ts";
import { aimPrompt, handsPrompt, type HandsPrompt, hudScale, type HudModel, partMark } from "./logic.ts";

declare global {
  interface Window {
    /** The last 200 HUD events (gaze_part, gaze_stock), for tests and the console. */
    __sgEvents?: HudEvent[];
  }
}

/** A spare's tag counts as in view within this range (m) and facing the eye within this angle (degrees). */
const TAG_RANGE = 6;
const TAG_ANGLE = 78;
const HEAVY_INTERVAL = 0.1; // s
const CHECK_RANGE = 14; // m
const MAX_CHECKS = 5;

/** The green check of a fixed part. */
export type CheckDisplay = { partId: PartId; name: string; x: number; y: number };

/** The focused box (or spare wheel). */
export type FocusStock = {
  stockId: string;
  location: BoxLocation;
  /** What it looks like: a lamp, a mirror, a brake disc, a wheel. */
  what: SpareLook;
  /** Whether its tag is with it (on the shelf, or a wheel's tread); a part taken off the shelf left its tag there. */
  tagged: boolean;
};

export type Perception = {
  readonly core: HudCore;
  /** Per-frame state; valid inside onUpdate callbacks. Mutated in place. */
  readonly state: {
    width: number;
    height: number;
    /** The HUD's scale factor for this view (see hudScale): every pixel constant is multiplied by it. */
    scale: number;
    gazeActive: boolean;
    gazePx: { x: number; y: number };
    crouching: boolean;
    focus: FocusInfo | null;
    /** Where the gaze last landed on the focused part, in screen pixels (null: off screen). */
    focusAnchor: { x: number; y: number } | null;
    /** The focused box (never together with `focus`). */
    focusStock: FocusStock | null;
    /** The focused part is its original taken off the car and put down ("part:<id>"), not its place on the car. */
    focusItem: string | null;
    dwelling: boolean;
    /** The spares whose tags are in view (box ids), nearest the gaze first. */
    sparesInView: string[];
    /** The focused part's mark: "fault found", "fixed", or null. */
    mark: string | null;
    /** Metres from the eye to where the gaze last landed on the focused part; null when unknown. */
    focusDistance: number | null;
    /** Checks of the fixed parts in view, nearest the gaze first. */
    checks: CheckDisplay[];
    /** The hands' prompt on the focus (handsPrompt), or null. */
    prompt: HandsPrompt | null;
    /** The prompt under the reticle on the bin or a spare's empty place (no callout there). */
    aim: HandsPrompt | null;
  };
  subscribe(listener: (event: HudEvent) => void): () => void;
  /** Called every frame after the state is updated. */
  onUpdate(listener: () => void): () => void;
  dispose(): void;
};

/** `model` is the job (read each tick). */
export function createPerception(world: World, model: () => HudModel): Perception {
  const core = new HudCore((id) => (model().boxes.has(id) ? (model().loose.has(id) ? "floor" : "shelf") : null));
  const events: HudEvent[] = (window.__sgEvents = []);
  core.subscribe((event) => {
    events.push(event);
    if (events.length > 200) events.splice(0, events.length - 200);
  });

  const { camera } = world;
  const eye = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const toEye = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const corner = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const gazeDir = new THREE.Vector3();
  const projScreen = new THREE.Matrix4();

  const state: Perception["state"] = {
    width: 1,
    height: 1,
    scale: 1,
    gazeActive: false,
    gazePx: { x: 0, y: 0 },
    crouching: false,
    focus: null,
    focusAnchor: null,
    focusStock: null,
    focusItem: null,
    dwelling: false,
    sparesInView: [],
    mark: null,
    focusDistance: null,
    checks: [],
    prompt: null,
    aim: null,
  };

  let sinceHeavy = Infinity;
  let checkable: { partId: PartId; name: string; point: THREE.Vector3 }[] = [];
  const bounds = new THREE.Box3();
  let focusPoint: THREE.Vector3 | null = null;
  let focusPointFor: string | null = null;
  /** Whether the gaze last landed on the focused part's original off the car (not its place). */
  let focusOnItem = false;
  let stockDistance: number | null = null;
  /** In the scene (not one put away, nor a tag whose part is in hand). */
  const inWorld = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === world.scene) return true;
    return false;
  };
  const updateListeners = new Set<() => void>();

  const project = (point: THREE.Vector3, out: { x: number; y: number }) => {
    corner.copy(point).project(camera);
    out.x = ((corner.x + 1) / 2) * state.width;
    out.y = ((1 - corner.y) / 2) * state.height;
    return corner.z < 1;
  };

  /** In the frustum, in range, facing the eye and not hidden: the angle and distance, else null. */
  const sighted = (mesh: THREE.Mesh, range: number, maxAngle: number) => {
    mesh.updateWorldMatrix(true, false);
    mesh.getWorldPosition(centre);
    toEye.copy(eye).sub(centre);
    const distance = toEye.length();
    if (distance > range || distance < 1e-3 || !frustum.containsPoint(centre)) return null;
    mesh.getWorldQuaternion(quat);
    normal.set(0, 0, 1).applyQuaternion(quat);
    const angle = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(normal.dot(toEye) / distance, -1, 1)));
    // A tag is only seen from its printed face.
    if (angle >= maxAngle) return null;
    // Line of sight: nothing nearer than the tag along the ray.
    const direction = toEye.clone().multiplyScalar(-1 / distance);
    const hit = world.raycast(eye, direction, distance + 0.02);
    if (hit && hit.object !== mesh && hit.distance < distance - 0.01) return null;
    // How far from where the technician looks: the gaze ray, or the view's centre without one.
    return { offAxis: direction.angleTo(gazeDir) };
  };

  const heavy = () => {
    projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreen);
    camera.getWorldPosition(eye);
    const ndc = world.controls.gazeActive ? world.controls.gazeNdc : { x: 0, y: 0 };
    gazeDir.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(eye).normalize();

    // The spares whose tags are in view, nearest the gaze first.
    const { boxes: inPlace } = model();
    const spares: { id: string; offAxis: number }[] = [];
    for (const [id, mesh] of world.stockLabels) {
      if (!inPlace.has(id) || !inWorld(mesh) || mesh.userData.noGaze) continue; // a tag whose part is away, a label in hand
      const seen = sighted(mesh, TAG_RANGE, TAG_ANGLE);
      if (seen) spares.push({ id, offAxis: seen.offAxis });
    }
    state.sparesInView = spares.sort((a, b) => a.offAxis - b.offAxis).map((s) => s.id);

    // Fixed parts: where their centre is, if it can be seen.
    checkable = [];
    for (const partId of model().fixed) {
      const object = world.parts.get(partId);
      if (!object) continue;
      object.updateWorldMatrix(true, true);
      const point = bounds.setFromObject(object).getCenter(new THREE.Vector3());
      const toPoint = point.clone().sub(eye);
      const distance = toPoint.length();
      if (distance > CHECK_RANGE || distance < 1e-3 || !frustum.containsPoint(point)) continue;
      const hit = world.raycast(eye, toPoint.multiplyScalar(1 / distance), distance + 0.02);
      let inside = !hit;
      for (let o: THREE.Object3D | null = hit?.object ?? null; o && !inside; o = o.parent) inside = o === object;
      if (hit && !inside && hit.distance >= distance - 0.01) inside = true; // nothing nearer than the centre
      if (inside) checkable.push({ partId, name: getPart(partId).name, point });
    }
  };

  const off = world.onFrame((dt) => {
    const now = Date.now();
    const container = world.renderer.domElement;
    state.width = container.clientWidth || 1;
    state.height = container.clientHeight || 1;
    state.scale = hudScale(state.width, location.search);
    state.gazeActive = world.controls.gazeActive;
    state.crouching = world.controls.crouching;
    const ndc = world.controls.gazeNdc;
    state.gazePx.x = ((ndc.x + 1) / 2) * state.width;
    state.gazePx.y = ((1 - ndc.y) / 2) * state.height;

    const hit = world.gaze();
    core.updateGaze(now, hit?.partId ?? null, hit?.stockId ?? null);
    state.dwelling = core.dwelling;
    state.focus = core.focused ? focusInfo(core.focused) : null;

    sinceHeavy += dt;
    if (sinceHeavy >= HEAVY_INTERVAL) {
      sinceHeavy = 0;
      heavy();
    }

    // A check on every fixed part that is in view.
    const checks: CheckDisplay[] = [];
    const reference = state.gazeActive ? state.gazePx : { x: state.width / 2, y: state.height / 2 };
    const p0 = { x: 0, y: 0 };
    for (const c of checkable) {
      if (!project(c.point, p0) || p0.x < 0 || p0.y < 0 || p0.x > state.width || p0.y > state.height) continue;
      checks.push({ partId: c.partId, name: c.name, x: p0.x, y: p0.y });
    }
    const gazeOfCheck = (c: CheckDisplay) => Math.hypot(c.x - reference.x, c.y - reference.y);
    checks.sort((a, b) => gazeOfCheck(a) - gazeOfCheck(b));
    state.checks = checks.slice(0, MAX_CHECKS);
    state.mark = core.focused ? partMark(model(), core.focused) : null;
    state.focusDistance = null;

    // The callout's anchor: where the gaze last hit the focused part, or the top of the focused box's label.
    state.focusAnchor = null;
    state.focusStock = null;
    state.focusItem = null;
    if (core.focused) {
      if (focusOnItem && model().removed.has(core.focused) && focusPointFor === core.focused) state.focusItem = `part:${core.focused}`;
      if (hit?.partId === core.focused) {
        focusPoint = (focusPoint ?? new THREE.Vector3()).copy(hit.point);
        focusPointFor = core.focused;
        focusOnItem = !!hit.itemId;
      }
      if (focusPoint && focusPointFor === core.focused) {
        const p = { x: 0, y: 0 };
        if (project(focusPoint, p)) state.focusAnchor = p;
        state.focusDistance = camera.getWorldPosition(eye).distanceTo(focusPoint);
      }
    } else if (core.focusedStock) {
      const id = core.focusedStock;
      const item = model().boxes.get(id);
      const label = world.stockLabels.get(id);
      if (item && label) {
        // its shape: a wheel looks like a wheel
        const spare = spareOf(item.partNumber);
        const what = spare ? spareLook(spare) : "wheel";
        if (hit?.stockId === id) stockDistance = hit.distance;
        // a part taken off the shelf left its tag there
        const tagged = !label.userData.noGaze;
        state.focusStock = { stockId: id, location: model().loose.has(id) ? "floor" : "shelf", what, tagged };
        const p = { x: 0, y: 0 };
        const away = tagged ? null : world.itemObject(id);
        if (away) {
          const b = bounds.setFromObject(away);
          if (project(new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2), p)) state.focusAnchor = p;
        } else {
          label.updateWorldMatrix(true, false);
          const size = label.userData.labelSize as { height: number };
          if (project(label.localToWorld(new THREE.Vector3(0, size.height / 2, 0)), p)) state.focusAnchor = p;
        }
      }
    }

    const m = model();
    state.prompt = handsPrompt(
      m,
      state.focus
        ? {
            kind: "part",
            partId: state.focus.partId,
            place: state.focusItem ? "loose" : m.removed.has(state.focus.partId) ? "empty" : "car",
            mark: state.mark,
            distance: state.focusDistance,
          }
        : state.focusStock
          ? { kind: "box", boxId: state.focusStock.stockId, what: state.focusStock.what, distance: stockDistance }
          : null,
    );

    state.aim =
      state.focus || state.focusStock || !hit
        ? null
        : hit.bin
          ? aimPrompt(m, { kind: "bin", distance: hit.distance })
          : hit.homeOf
            ? aimPrompt(m, { kind: "home", boxId: hit.homeOf, distance: hit.distance })
            : null;

    for (const listener of updateListeners) listener();
  });

  return {
    core,
    state,
    subscribe: (listener) => core.subscribe(listener),
    onUpdate(listener) {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
    dispose() {
      off();
      updateListeners.clear();
      delete window.__sgEvents;
    },
  };
}
