// The car's paint, a new colour for every car that comes in (arrival.ts). The
// paint is one material, `Body_Paint`, on the car and on the spare panels
// (spares.glb), so a colour is one assignment. The damaged fenders and rear
// wing carry the paint baked into their colour textures (the paint's colour,
// gouged to primer, scratched to metal):
// their shader swaps the old paint for the new where a texel is the paint
// (a texel that is a multiple of the paint's colour), leaving primer, metal and
// cracks as they are. Patch after the ambient occlusion (ao.ts), which sets
// onBeforeCompile too: this one wraps it.
import * as THREE from "three";

/** Real car colours (sRGB). */
export const CAR_COLOURS: readonly { name: string; hex: number }[] = [
  { name: "rally blue", hex: 0x1c3f94 },
  { name: "signal red", hex: 0xb01018 },
  { name: "pearl white", hex: 0xe6e6e1 },
  { name: "silver", hex: 0xa7abb1 },
  { name: "graphite", hex: 0x3a3e44 },
  { name: "black", hex: 0x121315 },
  { name: "racing green", hex: 0x14482f },
  { name: "sunburst yellow", hex: 0xe0b00a },
  { name: "flame orange", hex: 0xd2541a },
  { name: "teal", hex: 0x0f6a74 },
  { name: "burgundy", hex: 0x5c1526 },
];

/** Materials with the paint baked into their texture. */
const BAKED = /^SG (fender dented|rear wing torn)/;

export type Paint = {
  /** Paint the car (and the spare panels) this colour. */
  set(hex: number): void;
  /** A colour at random, never the one on now. */
  random(rand?: () => number): number;
  readonly current: number;
};

export function createPaint(roots: THREE.Object3D[]): Paint {
  const flat = new Set<THREE.MeshStandardMaterial>();
  const baked = new Set<THREE.MeshStandardMaterial>();
  for (const root of roots) {
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        const s = mat as THREE.MeshStandardMaterial;
        if (!s.isMeshStandardMaterial) continue;
        if (s.name === "Body_Paint") flat.add(s);
        else if (BAKED.test(s.name)) baked.add(s);
      }
    });
  }
  // The colour the textures were baked with: the car's own paint as loaded (linear).
  const original = [...flat][0]?.color.clone() ?? new THREE.Color(0.0035, 0.0264, 0.1452);
  const uniforms = { sgPaintFrom: { value: original.clone() }, sgPaintTo: { value: original.clone() } };
  for (const m of baked) {
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      before.call(m, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "uniform vec3 sgPaintFrom;\nuniform vec3 sgPaintTo;\nvoid main() {")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          {
            // how much of the texel is the old paint: its projection on the paint's colour, and how little is left over
            float k = dot(diffuseColor.rgb, sgPaintFrom) / max(dot(sgPaintFrom, sgPaintFrom), 1e-6);
            vec3 rest = diffuseColor.rgb - k * sgPaintFrom;
            float paint = (1.0 - smoothstep(0.08, 0.3, length(rest) / max(length(diffuseColor.rgb), 1e-4))) * step(0.0, k);
            diffuseColor.rgb += paint * k * (sgPaintTo - sgPaintFrom);
          }`,
        );
    };
    m.customProgramCacheKey = () => "sg-paint";
    m.needsUpdate = true;
  }
  let current = original.getHex();
  return {
    set(hex) {
      current = hex;
      for (const m of flat) m.color.setHex(hex);
      uniforms.sgPaintTo.value.setHex(hex);
    },
    random(rand = Math.random) {
      const others = CAR_COLOURS.filter((c) => c.hex !== current);
      return others[Math.floor(rand() * others.length)].hex;
    },
    get current() {
      return current;
    },
  };
}
