// The car arrives: the roller door is up, the customer's car drives in off the
// forecourt (wheels turning) and stops in its place, seen from inside the
// garage. The caller (web/index.tsx) then fades to black, calls `finish` (the
// car in its place, the door down, the outside gone) and puts the technician
// at the start. Only while it plays: the forecourt, a sky and a daylight lamp
// outside the door, and the camera is the cutscene's, not the technician's.
import * as THREE from "three";
import { CAR_DIMS, ROOM } from "./layout.ts";

/** Seconds: the drive in, then a moment's hold on the car in its place. */
export const DRIVE_S = 6.2;
const HOLD_S = 1.1;
/** Where the car starts, on the forecourt (x of its centre). */
const START_X = -16;

export type ArrivalRun = {
  /** Resolves when the car has stopped and the hold is over, or at once when skipped. */
  done: Promise<void>;
  skip(): void;
  /** Put everything as it is for the job: the car in its place, the door down, the outside gone. */
  finish(): void;
};

type Deps = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  car: THREE.Object3D;
  garage: THREE.Object3D;
  onFrame(callback: (dt: number) => void): () => void;
};

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const smooth = (t: number) => t * t * (3 - 2 * t);

export function createArrival(deps: Deps) {
  const { scene, camera, renderer, car, garage } = deps;
  const curtain = garage.getObjectByName("door-curtain") as THREE.Mesh | undefined;
  const rail = garage.getObjectByName("door-rail") as THREE.Mesh | undefined;
  const curtainY = curtain?.position.y ?? ROOM.door.height / 2;
  const railY = rail?.position.y ?? 0.04;
  const outside = buildOutside();
  const daylight = new THREE.DirectionalLight(0xfff4e0, 2.6);
  daylight.position.set(-22, 16, 9);
  daylight.target.position.set(-6, 0, 0);

  /** 0 the door down, 1 rolled up into its drum box. */
  const door = (up: number) => {
    const open = Math.min(1, Math.max(0, up));
    if (curtain) {
      curtain.scale.y = Math.max(0.03, 1 - open);
      curtain.position.y = ROOM.door.height - (curtain.scale.y * ROOM.door.height) / 2;
      curtain.visible = open < 0.99;
    }
    if (rail) rail.position.y = railY + open * (ROOM.door.height - 0.12);
  };

  function play(): ArrivalRun {
    // The wheels turn about their hubs: each wheel object's pose, and its hub and axle in its parent's frame.
    car.position.set(0, 0, 0);
    car.updateMatrixWorld(true);
    type Wheel = { o: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; pivot: THREE.Vector3; axis: THREE.Vector3 };
    const wheels: Wheel[] = [];
    const hidden: THREE.Object3D[] = [];
    car.traverse((o) => {
      const id: unknown = o.userData.partId ?? o.userData.repairedFor;
      if (typeof id === "string" && id.startsWith("wheel_") && o.parent) {
        const front = id.includes("front");
        const left = id.includes("left");
        const hub = new THREE.Vector3(front ? CAR_DIMS.frontAxleX : CAR_DIMS.rearAxleX, CAR_DIMS.wheelRadius, left ? -CAR_DIMS.wheelZ : CAR_DIMS.wheelZ);
        const parentQuat = o.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
        wheels.push({ o, pos: o.position.clone(), quat: o.quaternion.clone(), pivot: o.parent.worldToLocal(hub), axis: new THREE.Vector3(0, 0, 1).applyQuaternion(parentQuat).normalize() });
      }
      if (o.userData.debrisOf && o.visible) hidden.push(o); // the shards would slide in with the car
    });
    for (const o of hidden) o.visible = false;
    scene.add(outside, daylight, daylight.target);
    door(1);

    let t = 0;
    let skipped = false;
    let resolve = () => {};
    const done = new Promise<void>((r) => (resolve = r));
    const spin = new THREE.Quaternion();
    const offset = new THREE.Vector3();
    const target = new THREE.Vector3();
    const place = () => {
      const k = easeOut(Math.min(1, t / DRIVE_S));
      const x = START_X * (1 - k);
      car.position.x = x;
      const angle = -(x - START_X) / CAR_DIMS.wheelRadius; // rolling forward (+X): clockwise seen from the right
      for (const w of wheels) {
        spin.setFromAxisAngle(w.axis, angle);
        offset.copy(w.pos).sub(w.pivot).applyQuaternion(spin);
        w.o.position.copy(w.pivot).add(offset);
        w.o.quaternion.copy(spin).multiply(w.quat);
      }
      // From inside, by the front right corner: the eye drifts in as the car comes, and follows it.
      const c = smooth(Math.min(1, t / (DRIVE_S + HOLD_S)));
      camera.position.set(4.9 - 1.2 * c, 1.6 - 0.1 * c, 3.3 - 0.7 * c);
      target.set(Math.max(x, -11) * 0.8 + 0.2, 0.85, 0);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      renderer.shadowMap.needsUpdate = true;
    };
    place();
    const off = deps.onFrame((dt) => {
      if (skipped) return;
      t += Math.min(dt, 0.1);
      place();
      if (t >= DRIVE_S + HOLD_S) resolve();
    });

    let finished = false;
    return {
      done,
      skip() {
        skipped = true;
        resolve();
      },
      finish() {
        if (finished) return;
        finished = true;
        off();
        car.position.set(0, 0, 0);
        for (const w of wheels) {
          w.o.position.copy(w.pos);
          w.o.quaternion.copy(w.quat);
        }
        for (const o of hidden) o.visible = true;
        scene.remove(outside, daylight, daylight.target);
        door(0);
        car.updateMatrixWorld(true);
        renderer.shadowMap.needsUpdate = true;
      },
    };
  }

  return {
    play,
    dispose() {
      outside.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose?.();
      });
    },
  };
}

/** The forecourt outside the door: asphalt with painted bays, a kerb, a low wall across the road, and a sky. */
function buildOutside(): THREE.Group {
  const g = new THREE.Group();
  g.name = "outside";
  const x0 = ROOM.xMin - 0.3; // the wall's outer face
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(...pos);
    mesh.userData.noGaze = true;
    g.add(mesh);
    return mesh;
  };
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.95 });
  const ground = new THREE.PlaneGeometry(40, 60).rotateX(-Math.PI / 2);
  add(ground, asphalt, [x0 - 20, -0.002, 0]);
  const paint = new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 0.8 });
  for (const z of [-2.6, 2.6]) add(new THREE.PlaneGeometry(9, 0.12).rotateX(-Math.PI / 2), paint, [x0 - 4.5, 0.001, z]);
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9a978f, roughness: 0.9 });
  add(new THREE.BoxGeometry(0.3, 0.14, 60), concrete, [x0 - 12, 0.07, 0]); // kerb across the road
  add(new THREE.BoxGeometry(0.4, 1.4, 60), new THREE.MeshStandardMaterial({ color: 0x8a5a44, roughness: 0.9 }), [x0 - 24, 0.7, 0]); // brick wall beyond
  // Sky: a dome, pale at the horizon, blue overhead (unlit).
  const sky = new THREE.SphereGeometry(55, 24, 12);
  const colours: number[] = [];
  const pos = sky.getAttribute("position");
  const low = new THREE.Color(0xdfe9f2);
  const high = new THREE.Color(0x6f9fd2);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.lerpColors(low, high, Math.min(1, Math.max(0, pos.getY(i) / 30)));
    colours.push(c.r, c.g, c.b);
  }
  sky.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  add(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false }), [x0, 0, 0]);
  return g;
}
