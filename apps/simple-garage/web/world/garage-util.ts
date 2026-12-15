// Small helpers for the garage builders: boxes, cylinders, colliders, canvas textures.
import * as THREE from "three";

export type V3 = [number, number, number];
export type Ctx = { g: THREE.Group; cols: THREE.Box3[]; rand: () => number };

export const mat = (color: number, roughness = 0.8, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, flatShading: true, ...extra });

/** Box of size [w,h,d] standing on y (bottom), centred on x and z. */
export function box(parent: THREE.Object3D, size: V3, m: THREE.Material | THREE.Material[], pos: V3, ry = 0, cast = false): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
  mesh.position.set(pos[0], pos[1] + size[1] / 2, pos[2]);
  mesh.rotation.y = ry;
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Cylinder. axis "y": pos is the centre of the base; "x"/"z": pos is the centre. */
export function cyl(
  parent: THREE.Object3D,
  r: number,
  h: number,
  m: THREE.Material | THREE.Material[],
  pos: V3,
  o: { axis?: "x" | "y" | "z"; rTop?: number; seg?: number; cast?: boolean } = {},
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(o.rTop ?? r, r, h, o.seg ?? 14);
  const mesh = new THREE.Mesh(geo, m);
  const axis = o.axis ?? "y";
  if (axis === "y") mesh.position.set(pos[0], pos[1] + h / 2, pos[2]);
  else {
    mesh.position.set(...pos);
    if (axis === "x") mesh.rotation.z = Math.PI / 2;
    else mesh.rotation.x = Math.PI / 2;
  }
  mesh.castShadow = o.cast ?? false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Collider of a footprint centred on (cx, cz), standing on y0. Optionally rotated about Y (the box is the bounding box). */
export function solid(ctx: Ctx, cx: number, cz: number, w: number, d: number, h: number, y0 = 0, ry = 0): THREE.Box3 {
  const c = Math.abs(Math.cos(ry));
  const s = Math.abs(Math.sin(ry));
  const hw = (w * c + d * s) / 2;
  const hd = (w * s + d * c) / 2;
  const b = new THREE.Box3(new THREE.Vector3(cx - hw, y0, cz - hd), new THREE.Vector3(cx + hw, y0 + h, cz + hd));
  ctx.cols.push(b);
  return b;
}

export function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A soft dark blob on the floor under a piece of furniture. */
let blobTexture: THREE.CanvasTexture | null = null;
export function contact(ctx: Ctx, cx: number, cz: number, w: number, d: number, ry = 0, y = 0.004) {
  blobTexture ??= canvas(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    r.addColorStop(0, "rgba(0,0,0,0.55)");
    r.addColorStop(0.6, "rgba(0,0,0,0.3)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w * 1.25, d * 1.25),
    new THREE.MeshBasicMaterial({ map: blobTexture, transparent: true, depthWrite: false, toneMapped: false }),
  );
  m.rotation.set(-Math.PI / 2, 0, ry);
  m.position.set(cx, y, cz);
  m.renderOrder = 2;
  m.userData.noGaze = true;
  ctx.g.add(m);
}

export function tiled(t: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const c = t.clone();
  c.needsUpdate = true;
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  return c;
}
