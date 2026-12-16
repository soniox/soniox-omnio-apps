// Walking and looking. A click on the view starts mouse-look (pointer lock):
// the mouse turns the head and the gaze is the middle of the view. Esc (the
// browser's) frees the pointer again. With a free pointer, the pointer is the
// technician's EYE (the glasses track gaze): it moves freely over the view and
// can go to the header or the debug panel without the view swinging round.
// Either way the arrow keys turn the head. W/A/S/D walk; Shift toggles the
// crouch (Shift, not Control: Ctrl+W/A/S/D are browser shortcuts, and Ctrl+W
// closes the tab). Holding E leans in towards what the eyes look at, to see
// small things up close. The floor is flat (y = 0);
// the car and the furniture are colliders the body walks round. Held back by
// a wall or the car at an angle, the body slides along it at walking pace (walkStep).
import * as THREE from "three";
import { CROUCH_HEIGHT, EYE_HEIGHT, ROOM } from "./layout.ts";

export type Pose = { position: [number, number, number]; target: [number, number, number] };

export type Controls = {
  /** Gaze in normalized device coordinates (-1..1, +y up). Valid while `gazeActive`. */
  readonly gazeNdc: THREE.Vector2;
  /** False while the pointer is outside the view: the glasses have lost the eyes. */
  readonly gazeActive: boolean;
  /** Mouse-look: the pointer is locked to the view, the mouse turns the head, the gaze is the middle of the view. */
  readonly mouseLook: boolean;
  readonly crouching: boolean;
  /** Walking right now (a key is held and the body is moving). */
  readonly moving: boolean;
  /** How far the head is leaning in right now, in metres. */
  readonly lean: number;
  update(dt: number): void;
  /** Called when the technician can't do what they tried (stand up under something low). Returns an unsubscribe. */
  onRefused(listener: (text: string) => void): () => void;
  setPose(pose: Pose): void;
  /** Put the gaze somewhere without a mouse (tests, screenshots). */
  setGaze(x: number, y: number): void;
  /**
   * Whether a click may take the pointer for mouse-look (on at first). Off, a click leaves the
   * pointer free, and a pointer already taken is given back: for what has to be clicked outside
   * the view, such as the browser asking for the microphone.
   */
  setLockAllowed(allowed: boolean): void;
  dispose(): void;
};

// Walking (a 175 cm technician, layout.ts): a run, 4.5 m/s forwards,
// slower sideways and backwards, a duck walk when crouched. Space jumps. The body speeds
// up over about half a second and stops in about a third (one step), and the
// head bobs a little with each step.
const WALK_SPEED = 4.5; // m/s forwards
const STRAFE_SPEED = 3.3; // m/s sideways
const BACK_SPEED = 2.7; // m/s backwards
const CROUCH_FACTOR = 0.4; // a duck walk, about 1.8 m/s
const JUMP_HEIGHT = 0.45; // m, a standing jump
const GRAVITY = 9.81; // m/s²
const ACCEL = 5; // 1/s, how quickly the body reaches walking speed
const DECEL = 9; // 1/s, how quickly it stops
const STEP_LENGTH = 1.3; // m, a running stride
const BOB = 0.012; // m, the eyes' rise and fall per step at full walking speed
const BODY_RADIUS = 0.28;
const KEY_TURN_RATE = 1.6;
const PITCH_LIMIT = 1.25;
const LOOK_SENSITIVITY = 0.0024; // rad per pixel of mouse movement in mouse-look
const LEAN_MAX = 0.7; // m: bending at the waist and craning the neck
const LEAN_STOP = 0.18; // the eyes stop this far from the surface looked at
const LEAN_RATE = 5; // 1/s, how quickly the head follows
const HEAD = 0.12; // the top of the head above the eyes
const SLIDE_HEAD_ON = 0.2; // rad: walking into a wall or the car closer to square than this stops; otherwise the body slides along it

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight"]);

/** The stride, then out of the colliders. */
function stepAxes(p: { x: number; y: number; z: number }, dx: number, dz: number, colliders: readonly THREE.Box3[]): void {
  p.x += dx;
  p.z += dz;
  pushOut(p, colliders);
}

/**
 * One stride of the feet by (dx, dz), as the controls walk: the stride, then
 * out of the colliders. Held back on one side (a wall, the car, a prop), the
 * body slides along it at walking pace, the whole stride in the
 * direction it could go, unless it walks into it nearly head-on (within
 * SLIDE_HEAD_ON of square). Mutates `p` (x, z; y is the eyes, for `pushOut`).
 * Pure otherwise: tests/walk.test.ts uses it.
 */
export function walkStep(p: { x: number; y: number; z: number }, dx: number, dz: number, colliders: readonly THREE.Box3[]): void {
  const len = Math.hypot(dx, dz);
  if (!len) return;
  const x0 = p.x;
  const z0 = p.z;
  stepAxes(p, dx, dz, colliders);
  const mx = p.x - x0;
  const mz = p.z - z0;
  const got = Math.hypot(mx, mz);
  if (got < 1e-5 || got > len * 0.98 || (mx * dx + mz * dz) / (got * len) < Math.sin(SLIDE_HEAD_ON)) return;
  const x1 = p.x;
  const z1 = p.z;
  p.x = x0;
  p.z = z0;
  stepAxes(p, (mx * len) / got, (mz * len) / got, colliders);
  if (Math.hypot(p.x - x0, p.z - z0) < got) {
    p.x = x1;
    p.z = z1;
  }
}

/**
 * Push the body (eyes at `position`, a BODY_RADIUS round) out of the colliders
 * that stand in its way (not what hangs above the eyes or lies below the
 * feet), and keep it in the room. Mutates `position`. Pure otherwise.
 */
export function pushOut(position: { x: number; y: number; z: number }, colliders: readonly THREE.Box3[]): void {
  for (const box of colliders) {
    if (box.min.y > position.y || box.max.y < 0.15) continue;
    const x0 = box.min.x - BODY_RADIUS;
    const x1 = box.max.x + BODY_RADIUS;
    const z0 = box.min.z - BODY_RADIUS;
    const z1 = box.max.z + BODY_RADIUS;
    if (position.x <= x0 || position.x >= x1 || position.z <= z0 || position.z >= z1) continue;
    const push = [position.x - x0, x1 - position.x, position.z - z0, z1 - position.z];
    const least = push.indexOf(Math.min(...push));
    if (least === 0) position.x = x0;
    else if (least === 1) position.x = x1;
    else if (least === 2) position.z = z0;
    else position.z = z1;
  }
  position.x = Math.max(ROOM.forecourtXMin, Math.min(ROOM.xMax, position.x));
}

/**
 * `reach` gives the distance from `origin` along `direction` to the first
 * thing in the way (or null): leaning in stops short of it.
 */
export function createControls(
  camera: THREE.PerspectiveCamera,
  element: HTMLElement,
  colliders: THREE.Box3[],
  reach: (origin: THREE.Vector3, direction: THREE.Vector3) => number | null = () => null,
): Controls {
  const gazeNdc = new THREE.Vector2(0, 0);
  let gazeActive = false;
  let crouching = false;
  let moving = false;
  let mouseLook = false;
  let lockAllowed = true;
  let yaw = 0;
  let pitch = 0;
  /** Eye height above the ground. */
  let eye = EYE_HEIGHT;
  /** A pose set from outside may float anywhere; walking snaps back to eye height. */
  let free = false;
  const position = new THREE.Vector3(0, EYE_HEIGHT, 0);
  const keys = new Set<string>();
  let lean = 0;
  /** The body's velocity over the floor, m/s (x, z), and how far the step cycle has gone. */
  const velocity = new THREE.Vector2();
  let stride = 0;
  let bob = 0;
  /** A jump: the feet's height off the floor and their upward speed. */
  let air = 0;
  let rise = 0;
  const leanDir = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const refusedListeners = new Set<(text: string) => void>();

  /** Something overhead that a standing head would hit. */
  const headroomBlocked = () =>
    colliders.some(
      (box) =>
        box.min.y > position.y + 0.05 &&
        box.min.y < EYE_HEIGHT + HEAD &&
        position.x > box.min.x - 0.1 &&
        position.x < box.max.x + 0.1 &&
        position.z > box.min.z - 0.1 &&
        position.z < box.max.z + 0.1,
    );

  const onPointerMove = (e: PointerEvent) => {
    if (mouseLook) {
      yaw -= e.movementX * LOOK_SENSITIVITY;
      pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch - e.movementY * LOOK_SENSITIVITY));
      return;
    }
    const r = element.getBoundingClientRect();
    gazeNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    gazeActive = true;
  };
  const onPointerLeave = () => {
    if (!mouseLook) gazeActive = false;
  };
  const onPointerDown = (e: PointerEvent) => {
    if (mouseLook || !lockAllowed || e.button !== 0) return;
    // Rejected (no user gesture, a sandboxed frame): the free pointer stays the gaze.
    void Promise.resolve(element.requestPointerLock()).catch(() => {});
  };
  const onLockChange = () => {
    mouseLook = document.pointerLockElement === element;
    if (mouseLook) {
      gazeNdc.set(0, 0);
      gazeActive = true;
    }
  };
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !MOVE_KEYS.has(e.code)) return;
    e.preventDefault();
    if (e.code === "Space") {
      // Off the floor only, standing, and not in a pose set from outside.
      if (!e.repeat && !crouching && !free && air === 0) rise = Math.sqrt(2 * GRAVITY * JUMP_HEIGHT);
      return;
    }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
      // Shift toggles the crouch (on the floor only)
      if (e.repeat || air > 0) return;
      if (crouching) standUp();
      else crouching = true;
      return;
    }
    keys.add(e.code);
  };
  const standUp = () => {
    if (!crouching) return;
    if (headroomBlocked()) {
      for (const listener of refusedListeners) listener("No room to stand up here.");
      return;
    }
    crouching = false;
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };
  const onBlur = () => {
    keys.clear();
  };

  element.addEventListener("pointermove", onPointerMove);
  element.addEventListener("pointerleave", onPointerLeave);
  element.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("pointerlockchange", onLockChange);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);

  function apply(dt: number) {
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    // Leaning moves the eyes along the line of sight through the gaze point,
    // so what is looked at stays under the eyes while it grows.
    let want = 0;
    camera.position.copy(position);
    camera.position.y += bob;
    camera.updateMatrixWorld();
    if (keys.has("KeyE")) {
      if (gazeActive) {
        raycaster.setFromCamera(gazeNdc, camera);
        leanDir.copy(raycaster.ray.direction);
      } else {
        camera.getWorldDirection(leanDir);
      }
      const room = reach(position, leanDir);
      want = Math.max(0, Math.min(LEAN_MAX, room === null ? LEAN_MAX : room - LEAN_STOP));
    }
    lean += (want - lean) * Math.min(1, dt * LEAN_RATE);
    if (lean < 0.002) lean = 0;
    camera.position.addScaledVector(leanDir, lean);
  }

  return {
    gazeNdc,
    get gazeActive() {
      return gazeActive;
    },
    get mouseLook() {
      return mouseLook;
    },
    get crouching() {
      return crouching;
    },
    get moving() {
      return moving;
    },
    get lean() {
      return lean;
    },
    onRefused(listener) {
      refusedListeners.add(listener);
      return () => refusedListeners.delete(listener);
    },
    update(dt) {
      dt = Math.min(dt, 0.1);
      let turn = 0;
      let nod = 0;
      if (keys.has("ArrowLeft")) turn += KEY_TURN_RATE;
      if (keys.has("ArrowRight")) turn -= KEY_TURN_RATE;
      if (keys.has("ArrowUp")) nod += KEY_TURN_RATE * 0.7;
      if (keys.has("ArrowDown")) nod -= KEY_TURN_RATE * 0.7;
      yaw += turn * dt;
      pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch + nod * dt));

      const forward = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
      const strafe = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
      // The speed wanted, in the body's frame: forwards, backwards and sideways differ; diagonals are no faster.
      let f = forward * (forward > 0 ? WALK_SPEED : BACK_SPEED);
      let s = strafe * STRAFE_SPEED;
      if (forward && strafe) {
        f *= Math.SQRT1_2;
        s *= Math.SQRT1_2;
      }
      if (crouching) {
        f *= CROUCH_FACTOR;
        s *= CROUCH_FACTOR;
      }
      const wantX = -Math.sin(yaw) * f + Math.cos(yaw) * s;
      const wantZ = -Math.cos(yaw) * f - Math.sin(yaw) * s;
      const rate = forward || strafe ? ACCEL : DECEL;
      const k = 1 - Math.exp(-rate * dt);
      velocity.x += (wantX - velocity.x) * k;
      velocity.y += (wantZ - velocity.y) * k;
      if (!forward && !strafe && velocity.lengthSq() < 0.0025) velocity.set(0, 0);
      const speed = velocity.length();
      moving = speed > 0;
      if (forward || strafe) free = false;
      if (moving) {
        const x0 = position.x;
        const z0 = position.z;
        walkStep(position, velocity.x * dt, velocity.y * dt, colliders);
        const got = Math.hypot(position.x - x0, position.z - z0);
        // Held back by a wall or the car: the body is not moving that way any more.
        if (got < speed * dt * 0.5) velocity.multiplyScalar(got / (speed * dt));
        if (air === 0) stride += got / STEP_LENGTH;
      }
      // One dip per step (the heel strike), as deep as the body is fast.
      const bobWant = -BOB * Math.min(1, speed / WALK_SPEED) * (0.5 - 0.5 * Math.cos(stride * 2 * Math.PI));
      bob += (bobWant - bob) * Math.min(1, dt * 20);
      if (!free) {
        eye += ((crouching ? CROUCH_HEIGHT : EYE_HEIGHT) - eye) * Math.min(1, dt * 8);
        if (air > 0 || rise > 0) {
          rise -= GRAVITY * dt;
          air += rise * dt;
          if (air <= 0) air = rise = 0;
          air = Math.min(air, ROOM.height - HEAD - eye);
        }
        position.y = eye + air;
      }
      apply(dt);
    },
    setPose(pose) {
      position.set(...pose.position);
      const d = new THREE.Vector3(...pose.target).sub(position);
      yaw = Math.atan2(-d.x, -d.z);
      pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      eye = position.y;
      crouching = eye < (EYE_HEIGHT + CROUCH_HEIGHT) / 2;
      free = Math.abs(eye - EYE_HEIGHT) > 0.01 && Math.abs(eye - CROUCH_HEIGHT) > 0.01;
      lean = 0;
      velocity.set(0, 0);
      bob = 0;
      air = rise = 0;
      apply(0);
    },
    setGaze(x, y) {
      if (mouseLook) return; // the gaze is the middle of the view
      gazeNdc.set(x, y);
      gazeActive = true;
    },
    setLockAllowed(allowed) {
      lockAllowed = allowed;
      if (!allowed && document.pointerLockElement === element) document.exitPointerLock();
    },
    dispose() {
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerleave", onPointerLeave);
      element.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (mouseLook) document.exitPointerLock();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    },
  };
}
