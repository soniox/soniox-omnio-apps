// The scrap bin: where broken parts go (shared/job.ts binHeld). A wheelie bin
// with its lid thrown back, a yellow-and-black SCRAP label on its front,
// against the right wall between the drums and the bench (PLACES.bin). Its
// object carries `userData.bin` for the gaze (world.ts).
import * as THREE from "three";
import { solid, type Ctx } from "./garage-util.ts";
import { PLACES } from "./layout.ts";

const W = 0.64; // width (along x)
const D = 0.6; // depth (along z)
const H = 0.92;
const WALL = 0.025;

export function buildBin(ctx: Ctx): THREE.Group {
  const g = new THREE.Group();
  g.name = "bin";
  g.userData.bin = true;
  g.position.set(PLACES.bin.x, 0, PLACES.bin.z);
  g.rotation.y = Math.PI; // its front to the room (-z)
  const plastic = new THREE.MeshStandardMaterial({ color: 0x2f4a36, roughness: 0.7 });
  const inside = new THREE.MeshStandardMaterial({ color: 0x141a16, roughness: 0.9 });
  const box = (size: [number, number, number], pos: [number, number, number], m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
    mesh.position.set(...pos);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  // the body: four walls and a floor, open at the top; dark inside
  box([W, H, WALL], [0, H / 2, D / 2 - WALL / 2], plastic);
  box([W, H, WALL], [0, H / 2, -D / 2 + WALL / 2], plastic);
  box([WALL, H, D], [W / 2 - WALL / 2, H / 2, 0], plastic);
  box([WALL, H, D], [-W / 2 + WALL / 2, H / 2, 0], plastic);
  box([W - 2 * WALL, 0.02, D - 2 * WALL], [0, 0.12, 0], inside);
  box([W + 0.04, 0.05, D + 0.04], [0, H - 0.01, 0], plastic); // the rim
  // the lid, thrown back against the wall on its hinge
  const lid = box([W + 0.06, 0.035, D + 0.02], [0, 0, 0], plastic);
  lid.geometry.translate(0, 0, -(D + 0.02) / 2);
  lid.position.set(0, H + 0.02, -D / 2 - 0.02);
  lid.rotation.x = -1.9;
  // wheels at the back
  const tyre = new THREE.MeshStandardMaterial({ color: 0x18191a, roughness: 0.85 });
  for (const x of [-W / 2 + 0.06, W / 2 - 0.06]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.05, 16), tyre);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.1, -D / 2 - 0.02);
    wheel.castShadow = true;
    g.add(wheel);
  }
  // the label on the front
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.2), new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.6 }));
  label.position.set(0, 0.6, D / 2 + 0.002);
  g.add(label);
  ctx.g.add(g);
  solid(ctx, PLACES.bin.x, PLACES.bin.z, W + 0.04, D + 0.2, H);
  return g;
}

function labelTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 440;
  c.height = 200;
  const x = c.getContext("2d")!;
  // hazard stripes round a yellow field
  x.fillStyle = "#e0b323";
  x.fillRect(0, 0, 440, 200);
  x.save();
  x.beginPath();
  x.rect(0, 0, 440, 200);
  x.rect(18, 18, 404, 164);
  x.clip("evenodd");
  x.fillStyle = "#111";
  for (let i = -200; i < 640; i += 36) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + 18, 0);
    x.lineTo(i + 18 - 200, 200);
    x.lineTo(i - 200, 200);
    x.fill();
  }
  x.restore();
  x.fillStyle = "#111";
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "900 76px system-ui, sans-serif";
  x.fillText("SCRAP", 220, 88);
  x.font = "600 26px system-ui, sans-serif";
  x.fillText("BROKEN PARTS ONLY", 220, 146);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
