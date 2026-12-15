// Screen-space ambient occlusion, applied inside the materials to the ambient
// light only (the HDRI's diffuse and reflections), never to the lamps' direct
// light, which the shadow maps already block. Each frame, before the scene is
// drawn, three's GTAOPass renders depth and normals at half resolution, works
// out the occlusion and denoises it; every MeshStandardMaterial then reads that
// texture at its pixel. No composer is involved, so whatever draws the frame
// (renderer.render, or the HUD's outline composer) gets the same occlusion.
import * as THREE from "three";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";

export type Occlusion = {
  /** Compute this frame's occlusion; call after the camera moved, before drawing. */
  update(): void;
  /** Let the standard materials under root read the occlusion (idempotent). */
  patch(root: THREE.Object3D): void;
  /** 0 turns it off (no pass, no darkening), 1 is the full effect. */
  setIntensity(value: number): void;
  dispose(): void;
};

/** The occlusion is computed at this fraction of the drawing buffer. */
const SCALE = 0.5;

export function createOcclusion(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): Occlusion {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const w = () => Math.max(1, Math.round(size.x * SCALE));
  const h = () => Math.max(1, Math.round(size.y * SCALE));
  const pass = new GTAOPass(scene, camera, w(), h());
  pass.output = GTAOPass.OUTPUT.Off;
  // radius in metres: wide enough for the car on its wheels to shade the floor under it
  pass.updateGtaoMaterial({ radius: 0.8, distanceExponent: 1, thickness: 1, scale: 1.5, samples: 12, distanceFallOff: 1 });
  pass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });

  const uniforms = {
    sgAoMap: { value: pass.gtaoMap as THREE.Texture },
    sgAoTexel: { value: new THREE.Vector2(1 / size.x, 1 / size.y) },
    sgAoIntensity: { value: 1 },
  };
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;

  const patched = new WeakSet<THREE.Material>();
  const onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader =
      "uniform sampler2D sgAoMap;\nuniform vec2 sgAoTexel;\nuniform float sgAoIntensity;\n" +
      shader.fragmentShader.replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
        {
          float sgAo = mix(1.0, texture2D(sgAoMap, gl_FragCoord.xy * sgAoTexel).r, sgAoIntensity);
          reflectedLight.indirectDiffuse *= sgAo;
          #if defined(USE_ENVMAP) && defined(STANDARD)
            reflectedLight.indirectSpecular *= computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), sgAo, material.roughness);
          #endif
        }`,
      );
  };
  const patchMaterial = (m: THREE.Material) => {
    if (patched.has(m) || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
    patched.add(m);
    m.onBeforeCompile = onBeforeCompile;
    m.needsUpdate = true;
  };

  let intensity = 1;
  return {
    update() {
      renderer.getDrawingBufferSize(size);
      if (Math.round(size.x * SCALE) !== pass.width || Math.round(size.y * SCALE) !== pass.height) {
        pass.setSize(w(), h());
        uniforms.sgAoTexel.value.set(1 / size.x, 1 / size.y);
      }
      if (intensity <= 0) return;
      const target = renderer.getRenderTarget();
      // @ts-expect-error: the pass's render takes buffers it does not use with OUTPUT.Off
      pass.render(renderer, null, null);
      renderer.setRenderTarget(target);
    },
    patch(root) {
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        if (Array.isArray(m)) m.forEach(patchMaterial);
        else patchMaterial(m);
      });
    },
    setIntensity(value) {
      intensity = value;
      uniforms.sgAoIntensity.value = value;
      uniforms.sgAoMap.value = value > 0 ? pass.gtaoMap : white;
    },
    dispose() {
      pass.dispose();
      white.dispose();
    },
  };
}
