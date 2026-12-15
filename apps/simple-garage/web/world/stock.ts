// The spares (shared/spares.ts): the real parts, cut from the car itself
// (`spare:<kind>` in spares.glb: the headlamp, wing mirror, brake disc, tail
// light, front fender, rear wing, exhaust, grille and door handle),
// standing bare on their board of the shelf, front to the room, each with a
// part-number tag propped in front of it in its brand's colour; the wheels
// stand upright in the wheel stand right of the shelf with the label stuck on
// the tread. The look-alikes are the same parts: the other hand's mirror,
// headlamp, tail light, fender or handle mirrored, the other discs scaled to their diameter; the fog lamp,
// which the car has no model of, is a small round lamp made here. A spare in
// hand or fitted is not drawn. Each one has a printed label mesh (part number
// very large), for the technician's own eyes: `userData.labelFor = item id`,
// `userData.labelSize` in metres, facing the label mesh's local +Z.
//
// A kind missing from spares.glb falls back to a placeholder (the wheel) or a
// plain block of the part's size.
// Importing this file touches no DOM; the label textures are made lazily in set().
import * as THREE from "three";
import { SHELF_BOXES, type ShelfBox, type Spare, spareKind, spareOf } from "../../shared/spares.ts";
import type { GarageAssets } from "./garage-assets.ts";
import { hubHeight, SHELF, stockPlace } from "./garage-slots.ts";
import { CAR_DIMS } from "./layout.ts";
import { rng } from "./kit.ts";

export type Stock = {
  object: THREE.Group;
  /** Make the scene match the list: add, move and remove boxes. Cheap when nothing changed. */
  set(boxes: ShelfBox[]): void;
  /** Put a box's group (taken away by the hands, web/world/items.ts) back in its place, upright. */
  home(id: string): void;
  /** The part (or wheel) of every box, by box id. */
  boxes: Map<string, THREE.Object3D>;
  /** The label mesh of every box, by box id. */
  labels: Map<string, THREE.Mesh>;
  dispose(): void;
};

/** A brand's print: the tag (and the label's band), and the ink on the band. BRAND_COLOUR in shared/spares.ts names `band` in words. */
type Scheme = { band: string; ink: string };

const SCHEMES: Record<string, Scheme> = {
  HARTWELL: { band: "#8f1f26", ink: "#ffffff" },
  MARLOW: { band: "#1f4f8a", ink: "#ffffff" },
  FERRANT: { band: "#e0b21a", ink: "#1a1a1a" },
  KESTREL: { band: "#2f7a4a", ink: "#ffffff" },
  BRANDT: { band: "#222222", ink: "#e8c040" },
  NORTON: { band: "#9a2228", ink: "#ffffff" },
};

const PX_PER_M = 3000;
/** The part-number tag in front of a part on the shelf: its label, the card's rim round it, how far it leans back. */
const TAG = { w: 0.11, h: 0.075, rim: 0.005, lean: THREE.MathUtils.degToRad(20) } as const;
/** A part narrower than this (a mirror, the fog lamp) has its tag beside it, not in front, so the tag does not hide it. */
const TAG_BESIDE_BELOW = 0.25;
/** The part stands this far behind its place's front line, the tag in between. */
const PART_BACK = 0.045;
/** The brake disc on the car (the spare model) is this diameter; the others are scaled from it. */
const DISC_MODEL_MM = 330;

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function schemeFor(brand: string): Scheme {
  const upper = brand.toUpperCase();
  for (const key of Object.keys(SCHEMES)) if (upper.includes(key)) return SCHEMES[key];
  const h = (hash(upper) % 360) / 360;
  const c = (l: number, s: number) => `#${new THREE.Color().setHSL(h, s, l).getHexString()}`;
  return { band: c(0.3, 0.55), ink: "#ffffff" };
}

/** A small round fog lamp (the car has no model of one): a black housing on a bracket, a ribbed lens, its axis along +Z, standing on y = 0. */
function fogLamp(): THREE.Group {
  const group = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.55 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.12, metalness: 1 });
  const lens = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.08, transparent: true, opacity: 0.55 });
  const r = 0.048;
  const cy = r + 0.02;
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.08, r * 0.85, 0.065, 32), plastic);
  housing.rotation.x = Math.PI / 2;
  housing.position.set(0, cy, -0.0325);
  const reflector = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 32), chrome);
  reflector.position.set(0, cy, 0.002);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.008, 32), lens);
  glass.rotation.x = Math.PI / 2;
  glass.position.set(0, cy, 0.006);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(r * 0.22, 16, 8), chrome);
  bulb.position.set(0, cy, -0.006);
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.05), plastic);
  bracket.position.set(0, 0.011, -0.035);
  group.add(housing, reflector, bulb, glass, bracket);
  return group;
}

function fitText(g: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, font: string, minSize = 8): number {
  let s = size;
  g.font = `${font.replace("{}", String(Math.round(s)))}`;
  const width = g.measureText(text).width;
  if (width > maxWidth) s = Math.max(minSize, (s * maxWidth) / width);
  g.font = font.replace("{}", String(Math.round(s)));
  return s;
}

/** Break a name into at most two lines of about equal length. */
function twoLines(g: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (g.measureText(text).width <= maxWidth) return [text];
  const words = text.split(" ");
  let best = [text];
  let bestWidth = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if (widest < bestWidth) {
      best = lines;
      bestWidth = widest;
    }
  }
  return best;
}

function drawLabel(spare: Spare, scheme: Scheme, width: number, height: number): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const W = Math.round(width * PX_PER_M);
  const H = Math.round(height * PX_PER_M);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d")!;
  const sans = `bold {}px "DejaVu Sans Condensed", "DejaVu Sans", Arial, sans-serif`;

  g.fillStyle = "#f4f1e6";
  g.fillRect(0, 0, W, H);
  // brand band
  const band = H * 0.2;
  g.fillStyle = scheme.band;
  g.fillRect(0, 0, W, band);
  g.fillStyle = scheme.ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  fitText(g, spare.brand.toUpperCase(), W * 0.9, band * 0.62, sans);
  g.fillText(spare.brand.toUpperCase(), W / 2, band / 2 + 1);

  // part number, as large as the width allows
  g.fillStyle = "#101010";
  const skuTop = band;
  const skuH = H * 0.4;
  const skuSize = fitText(g, spare.partNumber, W * 0.94, skuH * 0.92, `900 {}px "DejaVu Sans", Arial, sans-serif`);
  g.fillText(spare.partNumber, W / 2, skuTop + skuH / 2 + H * 0.01);

  // name, one or two lines
  const nameTop = skuTop + skuH;
  const nameH = H * 0.18;
  const nameFont = (px: number) => sans.replace("{}", String(Math.round(Math.max(10, px))));
  g.font = nameFont(nameH * 0.5);
  const lines = twoLines(g, spare.name, W * 0.92);
  let size = lines.length === 1 ? nameH * 0.58 : nameH * 0.46;
  for (let k = 0; k < 4; k++) {
    g.font = nameFont(size);
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    if (widest <= W * 0.92) break;
    size *= (W * 0.92) / widest;
  }
  g.font = nameFont(size);
  lines.forEach((l, i) => g.fillText(l, W / 2, nameTop + (nameH * (i + 0.5)) / lines.length));

  // barcode
  const bottomTop = nameTop + nameH + H * 0.02;
  const bottomH = H - bottomTop - H * 0.04;
  const random = rng(hash(spare.partNumber));
  g.fillStyle = "#101010";
  let x = W * 0.05;
  const barEnd = W * 0.95;
  while (x < barEnd) {
    const bw = Math.max(1, Math.round(W * 0.006 * (1 + Math.floor(random() * 3))));
    if (x + bw > barEnd) break;
    g.fillRect(x, bottomTop, bw, bottomH);
    x += bw + Math.max(1, Math.round(W * 0.006 * (1 + Math.floor(random() * 2))));
  }

  g.strokeStyle = "#101010";
  g.lineWidth = Math.max(2, W * 0.008);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The placeholder wheel, sized like the car's: a tyre on a five-spoke alloy, axle along X, centre at the origin. */
function placeholderWheel(): THREE.Group {
  const r = CAR_DIMS.wheelRadius;
  const w = CAR_DIMS.tyreWidth;
  const rim = r * 0.68;
  const group = new THREE.Group();
  // tyre: a torus about the axle, stretched to the tyre's width
  const tyre = new THREE.Mesh(new THREE.TorusGeometry((r + rim) / 2, (r - rim) / 2, 16, 48), new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.85 }));
  tyre.rotation.y = Math.PI / 2;
  tyre.scale.set(1, 1, w / (r - rim));
  group.add(tyre);
  const alloy = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.3, metalness: 1 });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rim, rim, w * 0.9, 40, 1, true), alloy);
  barrel.rotation.z = Math.PI / 2;
  group.add(barrel);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(rim * 0.22, rim * 0.22, w * 0.5, 24), alloy);
  face.rotation.z = Math.PI / 2;
  face.position.x = w * 0.15;
  group.add(face);
  for (let k = 0; k < 5; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, rim * 0.95, rim * 0.16), alloy);
    spoke.position.set(w * 0.3, 0, 0);
    spoke.rotation.x = (k / 5) * Math.PI * 2;
    spoke.translateY(rim * 0.5);
    group.add(spoke);
  }
  group.traverse((o) => (o.castShadow = o.receiveShadow = true));
  return group;
}

/** A label bent round a tyre of radius r: a plane of w x h curved about the axle (local X), its middle at the origin, facing +Z. */
function treadLabelGeometry(w: number, h: number, r: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h, 1, 8);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = p.getY(i) / r;
    p.setY(i, r * Math.sin(a));
    p.setZ(i, r * Math.cos(a) - r);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createStock(assets: GarageAssets): Stock {
  const object = new THREE.Group();
  object.name = "stock";
  const boxes = new Map<string, THREE.Object3D>();
  const labels = new Map<string, THREE.Mesh>();
  const tagMats = new Map<string, THREE.MeshStandardMaterial>();
  const tagGeometry = new THREE.BoxGeometry(TAG.w + 2 * TAG.rim, TAG.h + 2 * TAG.rim, 0.002).translate(0, 0, -0.001);
  let fog: THREE.Group | null = null;
  const labelMats = new Map<string, THREE.MeshStandardMaterial>();
  let last = "";

  const tagMaterial = (brand: string) => {
    const scheme = schemeFor(brand);
    let m = tagMats.get(scheme.band);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: scheme.band, roughness: 0.7 });
      tagMats.set(scheme.band, m);
    }
    return m;
  };

  const labelMaterial = (spare: Spare, lw: number, lh: number) => {
    let material = labelMats.get(spare.partNumber);
    if (!material) {
      const texture = drawLabel(spare, schemeFor(spare.brand), lw, lh);
      material = new THREE.MeshStandardMaterial({ color: texture ? 0xffffff : 0xf4f1e6, map: texture, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      labelMats.set(spare.partNumber, material);
    }
    return material;
  };

  const addLabel = (group: THREE.Group, item: ShelfBox, geometry: THREE.BufferGeometry, lw: number, lh: number, material: THREE.Material) => {
    const label = new THREE.Mesh(geometry, material);
    label.receiveShadow = true;
    label.name = `label:${item.id}`;
    label.userData.labelFor = item.id;
    label.userData.labelSize = { width: lw, height: lh };
    group.add(label);
    labels.set(item.id, label);
    return label;
  };

  const spareModel = (kind: string): THREE.Object3D | null => assets.spares.get(kind)?.clone() ?? null;

  /**
   * The part itself, turned front to the room (+Z): the models are in the car's
   * frame (+X forwards, +Z the car's right), a headlamp's lens to the front, a
   * mirror's glass to the rear, a disc's face to the side. The other hand is the
   * same model mirrored; a disc of another diameter is scaled.
   */
  const partModel = (spare: Spare): THREE.Object3D => {
    const kind = spareKind(spare);
    if (kind === "headlamp" && /fog/i.test(spare.name)) {
      fog ??= fogLamp();
      return fog.clone();
    }
    const model = spareModel(kind);
    if (!model) {
      const block = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.2).translate(0, 0.075, 0), new THREE.MeshStandardMaterial({ color: 0x8a8d91, roughness: 0.6 }));
      return block;
    }
    const turn = new THREE.Group();
    turn.add(model);
    if (kind === "headlamp") {
      if (/right-hand/i.test(spare.name)) model.scale.z *= -1; // the model is the left-hand lamp
      turn.rotation.y = -Math.PI / 2; // lens (+X) to the room
    } else if (kind === "mirror") {
      if (/left-hand/i.test(spare.name)) model.scale.z *= -1; // the model is the right-hand mirror
      turn.rotation.y = Math.PI / 2; // glass (-X) to the room
    } else if (kind === "disc") {
      const mm = Number(/(\d{3})\s*mm/.exec(spare.name)?.[1] ?? DISC_MODEL_MM);
      model.scale.multiplyScalar(mm / DISC_MODEL_MM); // on top of the node's own scale
      turn.rotation.x = -0.1; // stood on its edge, leaning back a little
    } else if (kind === "taillight") {
      if (/right-hand/i.test(spare.name)) model.scale.z *= -1; // the model is the left-hand light
      turn.rotation.y = Math.PI / 2; // lens (-X) to the room
    } else if (kind === "fender" || kind === "handle") {
      // the model is the left-hand one, its outside to the car's left (-Z): turned round, or mirrored for the right hand
      if (/right-hand/i.test(spare.name)) model.scale.z *= -1;
      else turn.rotation.y = Math.PI;
    } else if (kind === "wing") {
      turn.rotation.y = Math.PI / 2; // across the board, its back (-X) to the room, as seen behind the car
    } else if (kind === "grille") {
      turn.rotation.set(-0.12, -Math.PI / 2, 0); // its face (+X) to the room, leaning back on its bottom edge
    } else if (kind === "exhaust") {
      turn.rotation.y = 0.2; // side on, the tailpipes (-X) turned a little to the room
    }
    return turn;
  };

  const buildPart = (item: ShelfBox, spare: Spare): THREE.Group => {
    const group = new THREE.Group();
    // origin: the place's front line on the board; the part stands behind it, the tag in front
    const part = partModel(spare);
    const holder = new THREE.Group();
    holder.add(part);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    const partW = box.max.x - box.min.x;
    const beside = partW < TAG_BESIDE_BELOW;
    // beside: the part and its tag side by side, the pair centred on the place
    const tagX = beside ? partW / 2 + 0.012 + TAG.w / 2 + TAG.rim : 0;
    const shift = beside ? -tagX / 2 : 0;
    holder.position.set(shift - (box.min.x + box.max.x) / 2, -box.min.y, -PART_BACK - box.max.z);
    holder.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    holder.userData.sparePart = true; // what the hands take (web/world/items.ts); the tag stays on the shelf
    group.add(holder);
    // the tag: a card in the brand's colour, the label on its front, propped against the part
    const tag = new THREE.Group();
    tag.userData.badge = true;
    const card = new THREE.Mesh(tagGeometry, tagMaterial(spare.brand));
    card.position.y = TAG.h / 2 + TAG.rim;
    card.castShadow = card.receiveShadow = true;
    tag.add(card);
    const label = addLabel(tag, item, new THREE.PlaneGeometry(TAG.w, TAG.h), TAG.w, TAG.h, labelMaterial(spare, TAG.w, TAG.h));
    label.position.set(0, TAG.h / 2 + TAG.rim, 0.0005);
    tag.rotation.x = -TAG.lean;
    tag.position.set(shift + tagX, 0.001, beside ? -PART_BACK + 0.02 : -0.004);
    group.add(tag);
    group.updateMatrixWorld(true);
    const all = new THREE.Box3().setFromObject(group);
    group.userData.halfWidth = Math.max(-all.min.x, all.max.x);
    return group;
  };

  const buildWheel = (item: ShelfBox, spare: Spare): THREE.Group => {
    const group = new THREE.Group();
    const wheel = spareModel("wheel") ?? placeholderWheel();
    // turn the axle (the wheel's thinnest dimension) along X, then centre it on the origin
    const fit = new THREE.Group();
    fit.add(wheel);
    const size = new THREE.Box3().setFromObject(fit);
    if (size.max.z - size.min.z < size.max.x - size.min.x) {
      fit.rotation.y = Math.PI / 2;
      fit.updateMatrixWorld(true);
      size.setFromObject(fit);
    }
    const dims = size.getSize(new THREE.Vector3());
    const r = Math.max(dims.y, dims.z) / 2;
    const tw = dims.x;
    fit.position.sub(size.getCenter(new THREE.Vector3()));
    // upright in the stand's cradle, the origin on the floor under the hub
    const hub = new THREE.Group();
    hub.position.set(0, hubHeight(r), 0);
    hub.add(fit);
    group.add(hub);
    // the label is stuck on the tread, facing the room
    const lw = Math.min(0.17, tw * 0.75);
    const lh = 0.2;
    const label = addLabel(group, item, treadLabelGeometry(lw, lh, r + 0.002), lw, lh, labelMaterial(spare, lw, lh));
    // high on the front of the tread, where it faces up towards the eye
    const up = THREE.MathUtils.degToRad(35);
    hub.add(label);
    label.rotation.x = -up;
    label.position.set(0, r * Math.sin(up), r * Math.cos(up)).multiplyScalar(1 + 0.002 / r);
    return group;
  };

  const build = (item: ShelfBox, spare: Spare): THREE.Group => {
    const group = spareKind(spare) === "wheel" ? buildWheel(item, spare) : buildPart(item, spare);
    group.name = `stock:${item.id}`;
    group.userData.stockId = item.id;
    group.userData.partNumber = item.partNumber;
    return group;
  };

  const remove = (id: string) => {
    const group = boxes.get(id);
    if (!group) return;
    object.remove(group);
    group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.userData.labelFor) o.geometry.dispose(); // materials, textures and models are shared
    });
    boxes.delete(id);
    labels.delete(id);
  };

  return {
    object,
    boxes,
    labels,
    set(items) {
      const signature = items.map((i) => i.id).join(";");
      if (signature === last) return;
      last = signature;
      const keep = new Set<string>();
      for (const item of items) {
        const spare = spareOf(item.partNumber);
        if (!spare) continue;
        const place = stockPlace(item.place);
        let group = boxes.get(item.id) as THREE.Group | undefined;
        if (!group) {
          group = build(item, spare);
          boxes.set(item.id, group);
          object.add(group);
        }
        placeGroup(item, group, place);
        keep.add(item.id);
      }
      for (const id of [...boxes.keys()]) if (!keep.has(id)) remove(id);
    },
    home(id) {
      const group = boxes.get(id);
      const item = SHELF_BOXES.find((b) => b.id === id);
      if (!group || !item) return;
      object.add(group); // out of the hand's pivot
      placeGroup(item, group as THREE.Group, stockPlace(item.place));
    },
    dispose() {
      for (const id of [...boxes.keys()]) remove(id);
      for (const m of tagMats.values()) m.dispose();
      tagGeometry.dispose();
      for (const m of labelMats.values()) {
        m.map?.dispose();
        m.dispose();
      }
      tagMats.clear();
      labelMats.clear();
    },
  };

  function placeGroup(item: ShelfBox, group: THREE.Group, place: ReturnType<typeof stockPlace>) {
    group.position.copy(place.position);
    group.rotation.set(0, place.yaw, 0);
    group.scale.set(1, 1, 1);
    // A part wider than its place (a headlamp, a disc) at the end of a row is nudged in to stay in its bay;
    // one wider than the bay (the rear wing, on top of the racking) stands centred on it, its ends over the posts.
    const half = group.userData.halfWidth as number | undefined;
    if (half && item.place.on === "shelf") {
      const bayMin = SHELF.xMin + (item.place.rack - 1) * SHELF.bayW + SHELF.post / 2 + 0.01;
      const bayMax = bayMin + SHELF.bayW - SHELF.post - 0.02;
      group.position.x = 2 * half > bayMax - bayMin ? (bayMin + bayMax) / 2 : Math.min(bayMax - half, Math.max(bayMin + half, group.position.x));
    }
    group.updateMatrixWorld(true);
  }
}
