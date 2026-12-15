// The things the technician's hands move, and the physics they fall with
// (cannon-es). An item is a spare (its box id: the stock group of stock.ts) or
// a car part's original taken off the car ("part:<id>": a copy of the part's
// mesh). A spare on the shelf is taken without its tag: the tag (its card, with
// the part number) is the shelf's and stays in its place; a wheel keeps the
// label stuck on its tread.
//
// Where each item is comes from the job (shared/job.ts): in its place on the
// shelf (stock.ts draws it; a static body here, so thrown things land on it),
// in the hand (drawn in the middle of the view, just below the gaze, and never
// in the gaze's way), fitted to the car (not drawn: the car shows the part),
// or put down (a rigid body: it falls from the hand with the hand's own
// velocity, so a flick of the head flings it; `throwNext` throws it instead).
//
// The static world: the floor, the room's walls, the furniture's colliders,
// the car as two boxes (body and cabin), and the racking as its boards and
// posts, so a part can be put back on a shelf.
import * as CANNON from "cannon-es";
import * as THREE from "three";
import { fittedBoxes, type JobState, originalItem, originalOf } from "../../shared/job.ts";
import { type FaultKind, kindOf, type PartId } from "../../shared/parts.ts";
import { boxById, SHELF_BOXES, spareOf } from "../../shared/spares.ts";
import { SHELF } from "./garage-slots.ts";
import { CAR_DIMS, ROOM } from "./layout.ts";
import type { Stock } from "./stock.ts";

export type ItemsDeps = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  stock: Stock;
  /** The first thing along a ray (what the gaze would hit; held items are not hit). */
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, far: number): THREE.Intersection | null;
  /** The garage's colliders (walls and furniture); the racking's is replaced by its boards. */
  colliders: readonly THREE.Box3[];
  /** A copy of a car part's original as it stands on the car (world space). */
  takeOriginal(id: PartId): THREE.Object3D;
  /** The centre of a part's place on the car (a spare taken out of it starts there). */
  placeCentre(id: PartId): THREE.Vector3;
  /** Something moved: the shadows need drawing again. */
  moved(): void;
  /** An item that left the hand touched the floor (`thrown`: it was thrown); called again on later touches. */
  landed?(item: string, thrown: boolean): void;
};

export type Items = {
  /** Make the items match the job: taken, put down, fitted, back home. */
  sync(state: JobState): void;
  /** The next item put down is thrown, not let fall. */
  throwNext(): void;
  /** The hand is moving fast enough that letting go now is a throw (FLUNG_SPEED). */
  flung(): boolean;
  /** Per frame, after the camera moved. */
  update(dt: number): void;
  /** The object of an item in the world (in hand or put down), or null. */
  object(item: string): THREE.Object3D | null;
  /** The item in the hand, or null. */
  readonly held: string | null;
  dispose(): void;
};

type Where = "home" | "hand" | "loose" | "fitted" | "none";

type Entry = {
  id: string;
  /** At the item's centre; holds the content. */
  pivot: THREE.Group;
  /** The spare itself (its stock group's part, or the whole group for a wheel), or the original's copy. */
  content: THREE.Object3D;
  /** A spare taken without its tag: the stock group it came out of, and its place in it. */
  from: { group: THREE.Object3D; matrix: THREE.Matrix4 } | null;
  half: THREE.Vector3;
  /** The wheel's axle (0 x, 1 y, 2 z, in the pivot's frame), or -1. */
  axle: number;
  mass: number;
  body: CANNON.Body | null;
  where: Where;
  /** It left the hand thrown (not let fall). */
  thrown: boolean;
  /** While in hand: its rotation relative to the head. */
  hold: THREE.Quaternion;
};

/** kg, by kind: what a thrown part feels like against another. */
const MASS: Record<FaultKind, number> = { wheel: 19, mirror: 1.5, headlamp: 2.5, disc: 8, taillight: 1.2, fender: 3.5, wing: 4, exhaust: 9, grille: 1.8, handle: 0.4 };
const THROW_SPEED = 7.5; // m/s, along the gaze
const THROW_LIFT = 1.2; // m/s, up
const MAX_FLING = 9; // m/s: a flick of the head flings no faster
/** m/s: let go moving faster than this (a flick of the head), it was thrown, not put down. */
export const FLUNG_SPEED = 2.5;
const HOLD_RATE = 14; // 1/s: how quickly an item comes to the hand
const STEP = 1 / 60;

/** The car, for things that land on it: the body to the bonnet line, the cabin up to the roof. */
const CAR_BOXES = [
  new THREE.Box3(new THREE.Vector3(CAR_DIMS.tailX + 0.05, CAR_DIMS.floorY, -(CAR_DIMS.width / 2 - 0.02)), new THREE.Vector3(CAR_DIMS.noseX - 0.05, 0.98, CAR_DIMS.width / 2 - 0.02)),
  new THREE.Box3(new THREE.Vector3(-1.35, 0.98, -0.66), new THREE.Vector3(0.75, CAR_DIMS.roofY - 0.03, 0.66)),
];

const isRacking = (b: THREE.Box3) => Math.abs(b.max.y - SHELF.height) < 0.05 && b.min.z <= SHELF.zBack + 0.01 && Math.abs(b.min.x - (SHELF.xMin - 0.03)) < 0.1;

/** The racking as the physics sees it: four boards and the posts between the bays. */
function rackingBoxes(): THREE.Box3[] {
  const out: THREE.Box3[] = [];
  const z0 = SHELF.zBack;
  const z1 = SHELF.zBack + SHELF.depth;
  for (let level = 1; level <= 4; level++) {
    const y = SHELF.levelY[level];
    out.push(new THREE.Box3(new THREE.Vector3(SHELF.xMin, y - 0.03, z0), new THREE.Vector3(SHELF.xMax, y, z1)));
  }
  for (let i = 0; i <= SHELF.bays; i++) {
    const x = SHELF.xMin + i * SHELF.bayW;
    for (const z of [z0 + 0.02, z1 - 0.02]) out.push(new THREE.Box3(new THREE.Vector3(x - 0.02, 0, z - 0.02), new THREE.Vector3(x + 0.02, SHELF.height, z + 0.02)));
  }
  return out;
}

function staticBox(world: CANNON.World, b: THREE.Box3): CANNON.Body {
  const size = b.getSize(new THREE.Vector3());
  const centre = b.getCenter(new THREE.Vector3());
  const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(Math.max(size.x / 2, 0.005), Math.max(size.y / 2, 0.005), Math.max(size.z / 2, 0.005))) });
  body.position.set(centre.x, centre.y, centre.z);
  world.addBody(body);
  return body;
}

function setNoGaze(object: THREE.Object3D, on: boolean) {
  object.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    if (on) {
      o.userData.noGazeWas ??= !!o.userData.noGaze;
      o.userData.noGaze = true;
    } else if (o.userData.noGazeWas !== undefined) {
      o.userData.noGaze = o.userData.noGazeWas;
      delete o.userData.noGazeWas;
    }
  });
}

export function createItems(deps: ItemsDeps): Items {
  const { scene, camera, stock } = deps;
  const physics = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  physics.allowSleep = true;
  physics.broadphase = new CANNON.SAPBroadphase(physics);
  physics.defaultContactMaterial.friction = 0.45;
  physics.defaultContactMaterial.restitution = 0.18;

  // The floor and the room's walls (planes: nothing gets through them, however fast).
  const plane = (normal: THREE.Vector3, at: THREE.Vector3) => {
    const body = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    body.quaternion.set(q.x, q.y, q.z, q.w);
    body.position.set(at.x, at.y, at.z);
    physics.addBody(body);
    return body;
  };
  const floorBody = plane(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0));
  /** Items that touched the floor in this physics step: told after the step (the job then changes the world). */
  const touchedFloor = new Set<string>();
  plane(new THREE.Vector3(1, 0, 0), new THREE.Vector3(ROOM.xMin, 0, 0));
  plane(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(ROOM.xMax, 0, 0));
  plane(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, ROOM.zMin));
  plane(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, ROOM.zMax));
  for (const b of [...deps.colliders.filter((c) => !isRacking(c)), ...rackingBoxes(), ...CAR_BOXES]) staticBox(physics, b);

  // The spares in their places: static boxes, taken away with the spare.
  const homeBodies = new Map<string, CANNON.Body>();
  const homeBody = (id: string) => {
    const group = stock.boxes.get(id);
    if (!group || homeBodies.has(id)) return;
    group.updateWorldMatrix(true, true);
    const b = new THREE.Box3().setFromObject(group);
    b.expandByScalar(-0.01);
    if (b.isEmpty()) return;
    homeBodies.set(id, staticBox(physics, b));
  };
  for (const box of SHELF_BOXES) homeBody(box.id);

  // A spare's empty place while it is away: a faint outline of it (like an empty place on the car), for the
  // gaze to land on and put it back (userData.homeOf, world.ts; shared/job.ts putBack). Shown only while
  // that spare is in hand (showOutlines); hidden, the gaze passes through it.
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: 0x7fbbff, transparent: true, opacity: 0.16, depthWrite: false });
  const ghosts = new Map<string, THREE.Object3D>();
  const leaveOutline = (id: string, content: THREE.Object3D) => {
    content.updateWorldMatrix(true, true);
    const ghost = content.clone(true);
    ghost.traverse((o) => {
      o.userData = {};
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.material = ghostMaterial;
        mesh.castShadow = mesh.receiveShadow = false;
      }
    });
    ghost.userData.homeOf = id;
    content.matrixWorld.decompose(ghost.position, ghost.quaternion, ghost.scale);
    scene.add(ghost);
    ghosts.set(id, ghost);
  };
  const showOutlines = (held: string | null) => {
    for (const [id, ghost] of ghosts) ghost.traverse((o) => (o.visible = id === held));
  };
  const removeOutline = (id: string) => {
    const ghost = ghosts.get(id);
    if (ghost) scene.remove(ghost);
    ghosts.delete(id);
  };

  const entries = new Map<string, Entry>();
  let heldId: string | null = null;
  let throwPending = false;
  const handPos = new THREE.Vector3();
  const handPrev = new THREE.Vector3();
  const handVel = new THREE.Vector3();
  let handValid = false;

  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const q1 = new THREE.Quaternion();

  const kindOfItem = (id: string): FaultKind | null => {
    const own = originalOf(id);
    if (own) return kindOf(own);
    const box = boxById(id);
    return box ? (spareOf(box.partNumber)?.kind ?? null) : null;
  };

  /** Wrap an object in a pivot at its centre (world space kept). */
  const wrap = (id: string, content: THREE.Object3D): Entry => {
    content.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(content);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const pivot = new THREE.Group();
    pivot.name = `item:${id}`;
    pivot.userData.itemId = id;
    const own = originalOf(id);
    if (own) pivot.userData.partId = own; // the glasses know the part when they see it
    pivot.position.copy(centre);
    scene.add(pivot);
    pivot.updateMatrixWorld(true);
    pivot.attach(content);
    const half = size.multiplyScalar(0.5).max(new THREE.Vector3(0.012, 0.012, 0.012));
    const kind = kindOfItem(id);
    const dims = [half.x, half.y, half.z];
    const axle = kind === "wheel" ? dims.indexOf(Math.min(...dims)) : -1;
    return { id, pivot, content, half, axle, mass: kind ? MASS[kind] : 2, body: null, where: "none", thrown: false, hold: new THREE.Quaternion(), from: null };
  };

  const makeBody = (e: Entry): CANNON.Body => {
    const body = new CANNON.Body({ mass: e.mass, linearDamping: 0.04, angularDamping: 0.12 });
    if (e.axle >= 0) {
      const radius = Math.max(...[e.half.x, e.half.y, e.half.z].filter((_, i) => i !== e.axle));
      const width = [e.half.x, e.half.y, e.half.z][e.axle] * 2;
      const turn = new CANNON.Quaternion();
      // cannon's cylinder stands along Y: turned onto the axle
      if (e.axle === 0) turn.setFromEuler(0, 0, Math.PI / 2);
      else if (e.axle === 2) turn.setFromEuler(Math.PI / 2, 0, 0);
      body.addShape(new CANNON.Cylinder(radius, radius, width, 16), new CANNON.Vec3(0, 0, 0), turn);
    } else {
      body.addShape(new CANNON.Box(new CANNON.Vec3(e.half.x, e.half.y, e.half.z)));
    }
    body.sleepSpeedLimit = 0.12;
    body.sleepTimeLimit = 0.5;
    body.position.set(e.pivot.position.x, e.pivot.position.y, e.pivot.position.z);
    const q = e.pivot.quaternion;
    body.quaternion.set(q.x, q.y, q.z, q.w);
    body.addEventListener("collide", (ev: { body: CANNON.Body }) => {
      if (ev.body === floorBody) touchedFloor.add(e.id);
    });
    physics.addBody(body);
    return body;
  };

  const dropBody = (e: Entry) => {
    if (e.body) physics.removeBody(e.body);
    e.body = null;
  };

  const radius = (e: Entry) => e.half.length();

  /**
   * Where the hand holds an item: in the middle of the view, its top a little below the gaze (the reticle
   * and what it looks at stay clear); big things farther out.
   */
  const holdPoint = (e: Entry, out: THREE.Vector3) => {
    const r = radius(e);
    const ahead = 0.5 + r * 0.9;
    camera.getWorldDirection(v1);
    const up = v2.set(0, 1, 0).applyQuaternion(camera.quaternion);
    return out
      .copy(camera.position)
      .addScaledVector(v1, ahead)
      .addScaledVector(up, -(r * 0.85 + ahead * Math.tan(THREE.MathUtils.degToRad(5))));
  };

  const toHand = (e: Entry) => {
    dropBody(e);
    e.where = "hand";
    e.pivot.visible = true;
    if (!e.pivot.parent) scene.add(e.pivot);
    // keep the turn it had relative to the head: it does not spin round when taken
    e.hold.copy(camera.quaternion).invert().multiply(e.pivot.quaternion);
    setNoGaze(e.pivot, true);
    heldId = e.id;
    handValid = false;
  };

  const release = (e: Entry) => {
    setNoGaze(e.pivot, false);
    // not inside a wall or the car: back along the line from the eyes if something is nearer
    const eye = camera.position;
    v1.copy(e.pivot.position).sub(eye);
    const dist = v1.length();
    if (dist > 1e-3) {
      v1.multiplyScalar(1 / dist);
      const hit = deps.raycast(eye, v1, dist + radius(e));
      if (hit && hit.distance < dist + radius(e) * 0.5) e.pivot.position.copy(eye).addScaledVector(v1, Math.max(0.15, hit.distance - radius(e) * 0.8));
    }
    e.pivot.updateMatrixWorld(true);
    e.where = "loose";
    const body = makeBody(e);
    e.body = body;
    const fling = handVel.clone();
    if (fling.length() > MAX_FLING) fling.setLength(MAX_FLING);
    const flung = fling.length() >= FLUNG_SPEED;
    if (throwPending) {
      camera.getWorldDirection(v1);
      fling.addScaledVector(v1, THROW_SPEED).add(v2.set(0, THROW_LIFT, 0));
      body.angularVelocity.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    }
    e.thrown = throwPending || flung;
    throwPending = false;
    body.velocity.set(fling.x, fling.y, fling.z);
    if (heldId === e.id) heldId = null;
  };

  const home = (e: Entry) => {
    dropBody(e);
    setNoGaze(e.pivot, false);
    if (originalOf(e.id)) {
      // back on the car: its place shows the part again (world.setJob); the copy goes
    } else if (e.from) {
      // the part back in its stock group, behind its tag
      e.from.group.add(e.content);
      e.from.matrix.decompose(e.content.position, e.content.quaternion, e.content.scale);
      for (const c of e.from.group.children) if (c.userData.badge) setNoGaze(c, false);
      stock.home(e.id);
      homeBody(e.id);
    } else {
      stock.home(e.id);
      homeBody(e.id);
    }
    removeOutline(e.id);
    scene.remove(e.pivot);
    entries.delete(e.id);
    if (heldId === e.id) heldId = null;
  };

  const want = (state: JobState, id: string): Where => {
    const own = originalOf(id);
    if (own) return state.removed.includes(own) && !state.binned.includes(own) ? (state.held === id ? "hand" : "loose") : "none";
    if (!state.moved.includes(id)) return "home";
    if (state.held === id) return "hand";
    return fittedBoxes(state).includes(id) ? "fitted" : "loose";
  };

  /** What was fitted where at the last sync: a spare taken out of the car starts at its place. */
  let lastFitted: Partial<Record<PartId, string>> = {};

  return {
    get held() {
      return heldId;
    },
    sync(state) {
      const ids = new Set<string>([...SHELF_BOXES.map((b) => b.id), ...state.removed.map(originalItem), ...entries.keys()]);
      for (const id of ids) {
        const target = want(state, id);
        let e = entries.get(id);
        const now: Where = e?.where ?? (originalOf(id) ? "none" : "home");
        if (target === now) continue;
        if (target === "home" || target === "none") {
          if (e) home(e);
          continue;
        }
        if (!e) {
          // first time out: off the shelf, or off the car
          const own = originalOf(id);
          if (own) e = wrap(id, deps.takeOriginal(own));
          else {
            const group = stock.boxes.get(id);
            if (!group) continue;
            const body = homeBodies.get(id);
            if (body) physics.removeBody(body);
            homeBodies.delete(id);
            // the part without its tag; a wheel whole (its label is on the tread)
            const part = group.children.find((c) => c.userData.sparePart);
            leaveOutline(id, part ?? group);
            if (part) {
              const matrix = part.matrix.clone();
              e = wrap(id, part);
              e.from = { group, matrix };
              e.pivot.userData.stockId = id; // the glasses still know it as that spare
              for (const c of group.children) if (c.userData.badge) setNoGaze(c, true);
            } else e = wrap(id, group);
          }
          entries.set(id, e);
        }
        if (target === "hand") {
          if (e.where === "fitted") {
            // out of its place on the car: it starts there and comes to the hand
            const from = Object.entries(lastFitted).find(([, b]) => b === id)?.[0] as PartId | undefined;
            if (from) e.pivot.position.copy(deps.placeCentre(from));
            scene.add(e.pivot);
          }
          toHand(e);
        } else if (target === "loose") {
          if (e.where === "hand") release(e);
          else {
            e.where = "loose";
            e.thrown = false;
            if (!e.body) e.body = makeBody(e);
          }
        } else if (target === "fitted") {
          dropBody(e);
          setNoGaze(e.pivot, false);
          scene.remove(e.pivot);
          e.where = "fitted";
          if (heldId === id) heldId = null;
        }
      }
      lastFitted = { ...state.fitted };
      showOutlines(state.held);
      deps.moved();
    },
    flung: () => heldId !== null && handVel.length() >= FLUNG_SPEED,
    throwNext() {
      throwPending = true;
    },
    update(dt) {
      dt = Math.min(dt, 0.1);
      let moving = false;
      const held = heldId ? entries.get(heldId) : undefined;
      if (held) {
        holdPoint(held, handPos);
        if (handValid && dt > 0) {
          v1.copy(handPos).sub(handPrev).multiplyScalar(1 / dt);
          handVel.lerp(v1, Math.min(1, dt * 20));
        } else handVel.set(0, 0, 0);
        handPrev.copy(handPos);
        handValid = true;
        const k = 1 - Math.exp(-HOLD_RATE * dt);
        held.pivot.position.lerp(handPos, k);
        q1.copy(camera.quaternion).multiply(held.hold);
        held.pivot.quaternion.slerp(q1, k);
        held.pivot.updateMatrixWorld(true);
        moving = true;
      }
      let awake = false;
      for (const e of entries.values()) if (e.body && e.body.sleepState !== CANNON.Body.SLEEPING) awake = true;
      if (awake) {
        touchedFloor.clear();
        physics.step(STEP, dt, 4);
        for (const e of entries.values()) {
          const b = e.body;
          if (!b) continue;
          if (b.position.y < -1) {
            // fell out of the world: back onto the floor where it went
            b.position.y = Math.max(e.half.y, 0.3);
            b.velocity.setZero();
          }
          e.pivot.position.set(b.position.x, b.position.y, b.position.z);
          e.pivot.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
          e.pivot.updateMatrixWorld(true);
        }
        moving = true;
        // after the step: the job store flags each once (shared/job.ts landed) and may change the world
        for (const id of [...touchedFloor]) {
          const e = entries.get(id);
          if (e && e.where === "loose") deps.landed?.(id, e.thrown);
        }
      }
      if (moving) deps.moved();
    },
    object(item) {
      const e = entries.get(item);
      return e && e.where !== "fitted" ? e.pivot : null;
    },
    dispose() {
      for (const e of [...entries.values()]) home(e);
    },
  };
}
