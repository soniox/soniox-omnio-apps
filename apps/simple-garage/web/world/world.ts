// The simulated world: renderer, scene, the frame loop, and the gaze ray.
// Everything that is not React lives under web/world; the HUD reads from here.
import * as THREE from "three";
import { type JobState, placeOf } from "../../shared/job.ts";
import { CANDIDATES, isPartId, type PartId } from "../../shared/parts.ts";
import { SHELF_BOXES } from "../../shared/spares.ts";
import { createOcclusion, type Occlusion } from "./ao.ts";
import { loadCar } from "./car/index.ts";
import { type Controls, createControls } from "./controls.ts";
import { trackLoad } from "./loading.ts";
import { buildGarage } from "./garage.ts";
import { loadGarageAssets } from "./garage-assets.ts";
import { poseFromQuery, POSES } from "./poses.ts";
import { createItems } from "./items.ts";
import { createStock } from "./stock.ts";
import { type ArrivalRun, createArrival } from "./arrival.ts";
import { createGlassesOn, type GlassesRun, loadGlasses } from "./glasses.ts";
import { createPaint, type Paint } from "./paint.ts";

/** What the gaze ray lands on. */
export type GazeHit = {
  /** The car part looked at, if any. */
  partId: PartId | null;
  /** The box of spares looked at (its box id), if any. */
  stockId: string | null;
  /** A car part's original off the car ("part:<id>"), if that is what is looked at. */
  itemId: string | null;
  /** The gaze is on the scrap bin. */
  bin: boolean;
  /** The gaze is on the empty place of a spare taken (its outline on the shelf or in the wheel stand): its box id. */
  homeOf: string | null;
  /** The innermost object hit, for anything else that carries userData (shelf stock, tools). */
  object: THREE.Object3D;
  point: THREE.Vector3;
  distance: number;
};

export type World = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: Controls;
  car: THREE.Object3D;
  garage: THREE.Object3D;
  /** The object of every car part, by id (an empty place: its outline). */
  parts: Map<PartId, THREE.Object3D>;
  /** Ambient occlusion (ao.ts); `?ao=0` starts with it off. */
  occlusion: Occlusion;
  /** The carton of every box on the shelf, by box id. */
  stock: Map<string, THREE.Object3D>;
  /** The tag card of every box (userData.labelFor, labelSize), by box id. */
  stockLabels: Map<string, THREE.Mesh>;
  /**
   * Show the job: each place on the car with its part damaged (a fault not fixed), sound (a spare fitted
   * looks the same) or empty (an outline); the spares and the parts taken off where the hands
   * left them (items.ts). `repaired` forces parts sound (screenshots).
   */
  setJob(state: JobState, repaired?: ReadonlySet<PartId> | "all"): void;
  /** The next thing put down is thrown. */
  throwNext(): void;
  /** Letting go now would fling what is in hand (a flick of the head): it counts as thrown. */
  handFlung(): boolean;
  /** The car's paint (paint.ts): a new colour for every car that comes in. */
  paint: Paint;
  /** The car drives in through the open door (arrival.ts); the cutscene's camera until `finish`. */
  arrive(): ArrivalRun;
  /** The technician puts the glasses on (glasses.ts): they come up into view and onto the eyes. */
  putOnGlasses(): GlassesRun;
  /** An item put down or thrown touched the floor (items.ts; repeated on later touches: the job store flags it once). */
  onLanded(listener: (item: string, thrown: boolean) => void): () => void;
  /** An item's object in the world (in hand or put down): a box id or "part:<id>". */
  itemObject(item: string): THREE.Object3D | null;
  /** What the technician is looking at this frame, or null (nothing, or gaze lost). */
  gaze(): GazeHit | null;
  /** Anything in the scene along a ray; used for line-of-sight checks. */
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, far?: number): THREE.Intersection | null;
  /** Called every frame after the controls moved the camera and before rendering. Returns an unsubscribe. */
  onFrame(callback: (dt: number, time: number) => void): () => void;
  /**
   * Replace how a frame is drawn (for a post-processing composer). The default
   * is renderer.render(scene, camera). Pass null to restore it.
   */
  setRender(render: (() => void) | null): void;
  dispose(): void;
};

/** The HDRI's share of the light: the ambient fill and what metal and paint reflect. */
const ENV_INTENSITY = 0.7;

/**
 * The HDRI with most of its colour taken out: the Poly Haven garage is lit by warm
 * sodium-yellow lamps, which tinted the whole room. Keeps its brightness and layout.
 */
function neutralised(env: THREE.DataTexture): THREE.DataTexture {
  const keep = 0.3; // of the saturation
  const { data } = env.image as { data: Uint16Array | Float32Array };
  const half = data instanceof Uint16Array;
  const get = (i: number) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
  const set = (i: number, v: number) => (data[i] = half ? THREE.DataUtils.toHalfFloat(v) : v);
  const stride = data.length / (env.image.width * env.image.height);
  for (let i = 0; i < data.length; i += stride) {
    const r = get(i);
    const g = get(i + 1);
    const b = get(i + 2);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    set(i, y + (r - y) * keep);
    set(i + 1, y + (g - y) * keep);
    set(i + 2, y + (b - y) * keep);
  }
  env.needsUpdate = true;
  return env;
}

/** Async: the car (car/index.ts) and the garage's assets (garage-assets.ts) are loaded. */
export async function createWorld(container: HTMLElement): Promise<World> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  // A laptop's retina screen at 2x costs nearly twice the pixels of 1.5x for little gain.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  // Variance shadow maps: blurred once when drawn, one lookup per pixel, soft like the light of
  // a long LED strip. Nothing in the room moves but the car's parts and the boxes, so shadows
  // are drawn on demand.
  renderer.shadowMap.type = THREE.VSMShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  // Khronos PBR Neutral: keeps the paint's and the labels' colours, rolls off only the highlights.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const [car, assets, glassesModel] = await Promise.all([trackLoad(loadCar(), 850), loadGarageAssets(renderer), loadGlasses()]);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1d2024);
  // Image-based light: a real workshop's HDRI, for the ambient light and what metal and paint reflect.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(neutralised(assets.env)).texture;
  scene.environmentIntensity = ENV_INTENSITY;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 80);

  const garage = buildGarage(assets);
  const stock = createStock(assets);
  stock.set([...SHELF_BOXES]); // every spare, once: the hands take them from here (items.ts)
  scene.add(garage.object, car.object, stock.object);
  car.object.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  const occlusion = createOcclusion(renderer, scene, camera);
  occlusion.patch(scene); // before the repaired parts are taken out (setJob shows them)
  const paint = createPaint([car.object, stock.object]); // after the occlusion patch, which it wraps
  if (new URLSearchParams(location.search).get("ao") === "0") occlusion.setIntensity(0);

  const parts = new Map<PartId, THREE.Object3D>();
  car.object.traverse((o) => {
    if (isPartId(o.userData.partId)) parts.set(o.userData.partId, o);
  });

  // Repaired versions wait outside the scene (a hidden mesh would still stop the
  // gaze ray) and are swapped in for the damaged object by setJob.
  type Slot = { object: THREE.Object3D; parent: THREE.Object3D };
  const damaged = new Map<PartId, Slot>();
  const fixed = new Map<PartId, Slot>();
  const debris = new Map<PartId, Slot[]>();
  car.object.traverse((o) => {
    const { repairedFor, debrisOf } = o.userData;
    if (isPartId(repairedFor) && o.parent) fixed.set(repairedFor, { object: o, parent: o.parent });
    if (isPartId(debrisOf) && o.parent) debris.set(debrisOf, [...(debris.get(debrisOf) ?? []), { object: o, parent: o.parent }]);
  });
  for (const [id, slot] of fixed) {
    slot.parent.remove(slot.object);
    const found = parts.get(id);
    if (found?.parent) damaged.set(id, { object: found, parent: found.parent });
  }
  car.object.updateMatrixWorld(true);
  /** A part object's transform in the world, whether it is in the scene or not (the car never moves). */
  const worldOf = (slot: Slot) => {
    slot.parent.updateWorldMatrix(true, false);
    slot.object.updateMatrix();
    return new THREE.Matrix4().multiplyMatrices(slot.parent.matrixWorld, slot.object.matrix);
  };
  // An empty place: an outline of the part, faint, for the glasses (and the gaze) to find.
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: 0x7fbbff, transparent: true, opacity: 0.16, depthWrite: false });
  const ghosts = new Map<PartId, THREE.Object3D>();
  const ghostOf = (id: PartId) => {
    let ghost = ghosts.get(id);
    const good = fixed.get(id);
    if (!ghost && good) {
      ghost = good.object.clone();
      ghost.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          (o as THREE.Mesh).material = ghostMaterial;
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      ghost.userData = { partId: id, ghost: true };
      ghosts.set(id, ghost);
    }
    return ghost ?? null;
  };
  const centres = new Map<PartId, THREE.Vector3>();
  const placeCentre = (id: PartId) => {
    let c = centres.get(id);
    const good = fixed.get(id);
    if (!c && good) {
      const copy = good.object.clone();
      worldOf(good).decompose(copy.position, copy.quaternion, copy.scale);
      copy.updateMatrixWorld(true);
      c = new THREE.Box3().setFromObject(copy).getCenter(new THREE.Vector3());
      centres.set(id, c);
    }
    return (c ?? new THREE.Vector3()).clone();
  };

  type Look = "damaged" | "sound" | "empty";
  const shown = new Map<PartId, Look>();
  const showPlace = (id: PartId, look: Look, debrisOn: boolean) => {
    const good = fixed.get(id);
    const bad = damaged.get(id);
    for (const d of debris.get(id) ?? []) {
      if (debrisOn && !d.object.parent) d.parent.add(d.object);
      if (!debrisOn && d.object.parent) d.parent.remove(d.object);
    }
    if (!good || !bad || shown.get(id) === look) return;
    shown.set(id, look);
    const ghost = ghostOf(id);
    for (const o of [good.object, bad.object, ghost]) o?.removeFromParent();
    if (look === "empty") {
      if (ghost) good.parent.add(ghost);
      if (ghost) parts.set(id, ghost);
    } else {
      const show = look === "damaged" ? bad : good;
      show.parent.add(show.object);
      show.object.updateWorldMatrix(true, false);
      show.object.userData.partId = id;
      parts.set(id, show.object);
    }
    renderer.shadowMap.needsUpdate = true;
  };

  /** A copy of the part's original as it stands on the car: the hands take it away. */
  const takeOriginal = (id: PartId, isFault: boolean) => {
    const slot = (isFault ? damaged : fixed).get(id)!;
    const copy = slot.object.clone();
    for (const key of ["partId", "repairedFor", "debrisOf"]) delete copy.userData[key];
    worldOf(slot).decompose(copy.position, copy.quaternion, copy.scale);
    scene.add(copy);
    copy.updateMatrixWorld(true);
    return copy;
  };

  const colliders = [...garage.colliders, ...car.colliders];
  const controls = createControls(camera, container, colliders, (origin, direction) => raycast(origin, direction, 3)?.distance ?? null);
  controls.setPose(poseFromQuery(location.search) ?? POSES.start);

  const raycaster = new THREE.Raycaster();
  const raycast = (origin: THREE.Vector3, direction: THREE.Vector3, far = 60) => {
    raycaster.set(origin, direction);
    raycaster.far = far;
    return raycaster.intersectObjects(scene.children, true).find((hit) => hit.object.visible && !hit.object.userData.noGaze) ?? null;
  };

  let faults = new Set<PartId>();
  const landedListeners = new Set<(item: string, thrown: boolean) => void>();
  const items = createItems({
    scene,
    camera,
    stock,
    raycast: (origin, direction, far) => raycast(origin, direction, far),
    colliders: garage.colliders,
    takeOriginal: (id) => takeOriginal(id, faults.has(id)),
    placeCentre,
    moved: () => void (renderer.shadowMap.needsUpdate = true),
    landed: (item, thrown) => {
      for (const listener of landedListeners) listener(item, thrown);
    },
  });

  const setJob = (state: JobState, repaired?: ReadonlySet<PartId> | "all") => {
    faults = new Set(state.faults);
    items.sync(state);
    for (const { id } of CANDIDATES) {
      const place = placeOf(state, id);
      const forced = repaired === "all" || !!repaired?.has(id);
      const fault = faults.has(id) && !state.fixed.includes(id) && !forced;
      const look: Look = place.holds === "nothing" ? "empty" : fault ? "damaged" : "sound";
      showPlace(id, look, fault);
    }
  };

  let gazeFrame = -1;
  let gazeHit: GazeHit | null = null;
  let frame = 0;
  const gaze = () => {
    if (gazeFrame === frame) return gazeHit;
    gazeFrame = frame;
    gazeHit = null;
    if (!controls.gazeActive) return null;
    raycaster.setFromCamera(controls.gazeNdc, camera);
    raycaster.far = 60;
    const hit = raycaster.intersectObjects(scene.children, true).find((h) => h.object.visible && !h.object.userData.noGaze);
    if (!hit) return null;
    let partId: PartId | null = null;
    let stockId: string | null = null;
    let itemId: string | null = null;
    let bin = false;
    let homeOf: string | null = null;
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      if (o.userData.bin) bin = true;
      if (!homeOf && typeof o.userData.homeOf === "string") homeOf = o.userData.homeOf;
      if (!itemId && typeof o.userData.itemId === "string" && o.userData.itemId.startsWith("part:")) itemId = o.userData.itemId;
      if (!partId && isPartId(o.userData.partId)) partId = o.userData.partId;
      if (!stockId && typeof o.userData.stockId === "string") stockId = o.userData.stockId;
    }
    gazeHit = { partId, stockId, itemId, bin, homeOf, object: hit.object, point: hit.point, distance: hit.distance };
    return gazeHit;
  };

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const callbacks = new Set<(dt: number, time: number) => void>();
  const arrival = createArrival({
    scene,
    camera,
    renderer,
    car: car.object,
    garage: garage.object,
    onFrame: (callback) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
  });
  const glassesOn = createGlassesOn({
    scene,
    camera,
    glasses: glassesModel,
    onFrame: (callback) => {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
  });
  let render: (() => void) | null = null;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = clock.getDelta();
    frame++;
    controls.update(dt);
    camera.updateMatrixWorld();
    items.update(dt);
    for (const callback of callbacks) callback(dt, clock.elapsedTime);
    occlusion.update();
    if (render) render();
    else renderer.render(scene, camera);
    // For the screenshot tool: the scene has really been drawn.
    if (frame === 5) document.documentElement.dataset.sgReady = "1";
  });

  return {
    scene,
    camera,
    renderer,
    controls,
    car: car.object,
    garage: garage.object,
    parts,
    occlusion,
    stock: stock.boxes,
    stockLabels: stock.labels,
    setJob,
    throwNext: () => items.throwNext(),
    handFlung: () => items.flung(),
    paint,
    arrive: () => arrival.play(),
    putOnGlasses: () => glassesOn.play(),
    onLanded: (listener) => {
      landedListeners.add(listener);
      return () => void landedListeners.delete(listener);
    },
    itemObject: (item) => items.object(item),
    gaze,
    raycast,
    onFrame(callback) {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
    setRender(next) {
      render = next;
    },
    dispose() {
      renderer.setAnimationLoop(null);
      observer.disconnect();
      controls.dispose();
      items.dispose();
      arrival.dispose();
      stock.dispose();
      occlusion.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      delete document.documentElement.dataset.sgReady;
    },
  };
}
