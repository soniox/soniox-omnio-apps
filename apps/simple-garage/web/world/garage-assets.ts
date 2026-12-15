// The garage's downloaded assets (CREDITS.md): the props GLB, the room's PBR
// texture sets, the HDRI for image-based light, and the optional spares GLB
// (spares.glb). Everything is loaded once, up front, so the first frame
// that is drawn is the finished room.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import envUrl from "../assets/garage/garage_512.hdr?url";
import propsUrl from "../assets/garage/props.glb?url";
import { trackLoad } from "./loading.ts";

/** `tex/<set>_<map>.webp`, map = color | normal | rough. */
const TEXTURES = import.meta.glob<string>("../assets/garage/tex/*.webp", { eager: true, query: "?url", import: "default" });
/** Optional: until it exists the wheels on the shelf are placeholders. */
const SPARES = import.meta.glob<string>("../assets/spares.glb", { eager: true, query: "?url", import: "default" });

export type TextureSet = "floor" | "brick" | "plate" | "corrugated" | "wood" | "cardboard";
type MapKind = "color" | "normal" | "rough";

export type GarageAssets = {
  /** The props, by name (`prop:<name>` in props.glb). Clone before adding to the scene. */
  props: Map<string, THREE.Object3D>;
  /** The spares by kind (`spare:<kind>` in spares.glb): wheel, mirror, headlamp, disc. Empty until that file exists. */
  spares: Map<string, THREE.Object3D>;
  /** The HDRI, equirectangular, for PMREM. */
  env: THREE.DataTexture;
  /**
   * A PBR material from a texture set, tiled so one repeat of the texture covers
   * `tile` metres (UVs in metres, see `metreUVs`), or `repeat` times over 0..1 UVs.
   */
  pbr(set: TextureSet, o?: PbrOptions): THREE.MeshStandardMaterial;
};

export type PbrOptions = {
  repeat?: [number, number];
  color?: THREE.ColorRepresentation;
  roughness?: number;
  metalness?: number;
  normalScale?: number;
  /** Leave out the colour map (tinted surfaces that only borrow the relief). */
  noColor?: boolean;
  /** Leave out the roughness map: `roughness` alone (glazed tiles, whose map is near mirror). */
  noRough?: boolean;
  /** A colour map that replaces the set's own (hazard stripes, painted signs). */
  map?: THREE.Texture;
};

let loaded: Promise<GarageAssets> | null = null;

export function loadGarageAssets(renderer: THREE.WebGLRenderer): Promise<GarageAssets> {
  loaded ??= load(renderer);
  return loaded;
}

async function load(renderer: THREE.WebGLRenderer): Promise<GarageAssets> {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textureLoader = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const maps = new Map<string, THREE.Texture>();
  const textureJobs = Object.entries(TEXTURES).map(async ([path, url]) => {
    const name = path.split("/").pop()!.replace(".webp", "");
    const t = await trackLoad(textureLoader.loadAsync(url), 45);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    if (name.endsWith("_color")) t.colorSpace = THREE.SRGBColorSpace;
    maps.set(name, t);
  });

  // Weights: about each file's size in kB (the loading screen's bar).
  const propsJob = trackLoad(gltf.loadAsync(propsUrl), 1700).then((g) => byPrefix(g.scene, "prop:"));
  const sparesUrl = Object.values(SPARES)[0];
  const sparesJob = sparesUrl ? trackLoad(gltf.loadAsync(sparesUrl), 120).then((g) => byPrefix(g.scene, "spare:")) : Promise.resolve(new Map<string, THREE.Object3D>());
  const envJob = trackLoad(new HDRLoader().loadAsync(envUrl), 400);

  const [props, spares, env] = await Promise.all([propsJob, sparesJob, envJob, ...textureJobs]);
  env.mapping = THREE.EquirectangularReflectionMapping;

  const tiled = (set: TextureSet, kind: MapKind, repeat: [number, number]) => {
    const base = maps.get(`${set}_${kind}`);
    if (!base) return null;
    const t = base.clone(); // shares the image: one upload
    t.repeat.set(...repeat);
    return t;
  };

  return {
    props,
    spares,
    env: env as THREE.DataTexture,
    pbr(set, o = {}) {
      const repeat = o.repeat ?? [1, 1];
      const m = new THREE.MeshStandardMaterial({
        color: o.color ?? 0xffffff,
        roughness: o.roughness ?? 1,
        metalness: o.metalness ?? 0,
        map: o.map ?? (o.noColor ? null : tiled(set, "color", repeat)),
        normalMap: tiled(set, "normal", repeat),
        roughnessMap: o.noRough ? null : tiled(set, "rough", repeat),
      });
      if (o.map && o.map.repeat.x === 1 && o.map.repeat.y === 1) o.map.repeat.set(...repeat);
      m.normalScale.setScalar(o.normalScale ?? 1);
      return m;
    },
  };
}

function byPrefix(scene: THREE.Object3D, prefix: string): Map<string, THREE.Object3D> {
  const out = new Map<string, THREE.Object3D>();
  scene.traverse((o) => {
    // GLTFLoader strips ":" from node names; the name as written is in userData.name
    const name = typeof o.userData.name === "string" ? o.userData.name : o.name;
    if (!name.startsWith(prefix)) return;
    o.traverse((m) => {
      if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true;
    });
    out.set(name.slice(prefix.length), o);
  });
  return out;
}

/** A clone of a prop, placed: standing at (x, y, z), turned by ry about Y, scaled. */
export function placeProp(assets: GarageAssets, parent: THREE.Object3D, name: string, pos: [number, number, number], ry = 0, scale: number | [number, number, number] = 1): THREE.Object3D {
  const source = assets.props.get(name);
  if (!source) throw new Error(`garage: no prop ${name} in props.glb`);
  const o = source.clone();
  o.name = `prop:${name}`;
  o.position.set(...pos);
  o.rotation.set(0, ry, 0);
  if (typeof scale === "number") o.scale.setScalar(scale);
  else o.scale.set(...scale);
  parent.add(o);
  return o;
}

/**
 * Replace a box-like geometry's UVs with metres along the two axes of each face,
 * so a `pbr` material with `repeat = 1 / tile` tiles evenly whatever the size.
 */
export function metreUVs(geo: THREE.BufferGeometry, tile = 1): THREE.BufferGeometry {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}
