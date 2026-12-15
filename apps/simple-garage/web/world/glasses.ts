// Putting the glasses on, after the car has come in (web/index.tsx): the smart
// glasses (web/assets/glasses.glb, from Glasses.glb with its studio scene taken
// out) come up from below, lifted by their
// temples as hands put them on: the temples towards the technician, the back
// of the frame to the eye, tilted down at first, then up and onto the eyes.
// Drawn in the garage's own scene and light, hung on the camera; no HUD while it
// plays (the glasses are not on yet). The model is 2.2 units wide, its lenses to
// +X and the temples to -X: turned so the lenses face away and the temples
// come back to the eye, the front of the frame at the origin, scaled to a real
// 14.5 cm.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import glassesUrl from "../assets/glasses.glb?url";
import { trackLoad } from "./loading.ts";

/** Seconds: the whole put-on. */
export const GLASSES_ON_S = 2.1;
const WIDTH_M = 0.145;
/** From the frame's middle to a lens's middle, m (half the distance between the eyes). */
const LENS_X = 0.031;
/** The camera's near plane while the glasses come close (they pass right in front of the eye). */
const NEAR = 0.004;

export type GlassesRun = {
  /** Resolves when the glasses are on (or at once when skipped). */
  done: Promise<void>;
  skip(): void;
  /** For screenshots: hold the animation at `t` seconds. */
  seek(t: number): void;
};

/** The glasses, ready to hang on the camera: facing it, the front of the frame at the origin, life size. */
export async function loadGlasses(): Promise<THREE.Object3D> {
  const gltf = await trackLoad(new GLTFLoader().loadAsync(glassesUrl), 40);
  const model = gltf.scene.getObjectByName("Glasses") ?? gltf.scene;
  const frame = new THREE.MeshStandardMaterial({ name: "SG glasses frame", color: 0x16181b, metalness: 0.25, roughness: 0.32, side: THREE.DoubleSide });
  const lens = new THREE.MeshPhysicalMaterial({
    name: "SG glasses lens",
    color: 0xbfe0ff,
    metalness: 0,
    roughness: 0.04,
    transparent: true,
    opacity: 0.14,
    envMapIntensity: 2.4,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name;
    if (name === "Black") mesh.material = frame;
    else if (name === "Glass") mesh.material = lens;
    mesh.castShadow = mesh.receiveShadow = false;
    mesh.userData.noGaze = true;
    mesh.frustumCulled = false;
  });
  // Lenses to -Z (away, as worn), the temples to +Z (back towards the eye).
  const turned = new THREE.Group();
  model.rotation.y = Math.PI / 2;
  turned.add(model);
  turned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(turned);
  const size = box.getSize(new THREE.Vector3());
  const scale = WIDTH_M / size.x;
  model.position.set(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, -box.min.z);
  const rig = new THREE.Group();
  rig.name = "glasses";
  turned.scale.setScalar(scale);
  rig.add(turned);
  return rig;
}

type Key = { t: number; pos: [number, number, number]; rot: [number, number, number]; ease: (k: number) => number };
const smooth = (k: number) => k * k * (3 - 2 * k);
/**
 * In the camera's frame (metres, radians; the camera looks down -Z): the front of the frame's position. A negative
 * pitch lifts the temples (they reach back towards the eye) and drops the frame below them.
 */
const KEYS: Key[] = [
  { t: 0, pos: [0.01, -0.42, -0.34], rot: [-0.7, 0.05, 0.06], ease: smooth }, // below the view, in the hands
  { t: 0.9, pos: [-0.004, -0.115, -0.3], rot: [-0.32, 0, 0.02], ease: smooth }, // lifted into view: the temples point back at the eyes
  { t: 1.55, pos: [-0.018, -0.04, -0.1], rot: [-0.12, 0, 0], ease: smooth },
  // on: the frame just in front of the eyes, the right lens before this eye (the view is one eye, not between two)
  { t: GLASSES_ON_S, pos: [-LENS_X, -0.004, -0.016], rot: [0, 0, 0], ease: smooth },
];

export function createGlassesOn(deps: { scene: THREE.Scene; camera: THREE.PerspectiveCamera; glasses: THREE.Object3D; onFrame(callback: (dt: number) => void): () => void }) {
  const { scene, camera, glasses } = deps;
  const euler = new THREE.Euler();

  const pose = (t: number) => {
    let i = KEYS.findIndex((k) => k.t > t);
    if (i < 0) i = KEYS.length - 1;
    if (i === 0) i = 1;
    const a = KEYS[i - 1];
    const b = KEYS[i];
    const k = b.ease(Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))));
    glasses.position.set(...(a.pos.map((v, j) => v + (b.pos[j] - v) * k) as [number, number, number]));
    euler.set(...(a.rot.map((v, j) => v + (b.rot[j] - v) * k) as [number, number, number]));
    glasses.quaternion.setFromEuler(euler);
  };

  function play(): GlassesRun {
    const near = camera.near;
    camera.near = NEAR;
    camera.updateProjectionMatrix();
    if (!camera.parent) scene.add(camera);
    camera.add(glasses);
    let t = 0;
    let held: number | null = null;
    let resolve = () => {};
    const done = new Promise<void>((r) => (resolve = r));
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      off();
      camera.remove(glasses);
      if (camera.parent === scene) scene.remove(camera);
      camera.near = near;
      camera.updateProjectionMatrix();
      resolve();
    };
    pose(0);
    const off = deps.onFrame((dt) => {
      if (held !== null) return pose(held);
      t += Math.min(dt, 0.3); // a slow frame keeps time; a hitch (a hidden tab) does not jump to the end
      pose(t);
      if (t >= GLASSES_ON_S) end();
    });
    return {
      done,
      skip: end,
      seek(at) {
        held = at;
        pose(at);
      },
    };
  }

  return { play };
}
