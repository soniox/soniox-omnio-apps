// The focused part's outline, drawn with three's OutlinePass. It hooks into
// the frame through world.setRender. With nothing focused, the frame is drawn
// the plain way (renderer.render), so the picture is exactly what it was
// without the HUD; with a focus, a composer draws the scene into a
// multisampled half-float target, outlines the part, and OutputPass applies
// the renderer's tone mapping and colour space. Materials are never touched.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutlinePass } from "three/examples/jsm/postprocessing/OutlinePass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import type { World } from "../world/world.ts";
import type { Perception } from "./perception.ts";

export const OUTLINE_COLOR = 0x7fbbff;

export function installHighlight(world: World, perception: Perception): () => void {
  const { renderer, scene, camera } = world;
  const size = renderer.getSize(new THREE.Vector2());
  const ratio = renderer.getPixelRatio();
  const target = new THREE.WebGLRenderTarget(size.x * ratio, size.y * ratio, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(ratio);
  composer.setSize(size.x, size.y);
  composer.addPass(new RenderPass(scene, camera));
  const outline = new OutlinePass(size.clone(), scene, camera);
  outline.edgeStrength = 3.5;
  outline.edgeGlow = 0.35;
  outline.edgeThickness = 1.6;
  outline.pulsePeriod = 0;
  outline.visibleEdgeColor.set(OUTLINE_COLOR);
  outline.hiddenEdgeColor.set(0x1d4f8f);
  composer.addPass(outline);
  composer.addPass(new OutputPass());

  let lastW = size.x;
  let lastH = size.y;
  const vec = new THREE.Vector2();

  world.setRender(() => {
    const { focus, focusStock, focusItem } = perception.state;
    const object = focusItem ? world.itemObject(focusItem) : focus ? world.parts.get(focus.partId) : focusStock ? (world.itemObject(focusStock.stockId) ?? world.stock.get(focusStock.stockId)) : undefined;
    if (!object) {
      renderer.render(scene, camera);
      return;
    }
    renderer.getSize(vec);
    if (vec.x !== lastW || vec.y !== lastH) {
      lastW = vec.x;
      lastH = vec.y;
      composer.setSize(vec.x, vec.y);
    }
    outline.selectedObjects = [object];
    composer.render();
  });

  return () => {
    world.setRender(null);
    outline.dispose();
    composer.dispose();
    target.dispose();
  };
}
