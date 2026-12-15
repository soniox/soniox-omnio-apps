# Credits

Every third-party asset in this app, where it came from and its licence. CC0
assets need no credit; they are listed so their source can be checked.

## Garage

Files in `web/assets/garage/`. Processed with Blender and gltf-transform.

### HDRI (`garage_512.hdr`)

| Asset | Author | Source | Licence |
|---|---|---|---|
| Garage | Greg Zaal | https://polyhaven.com/a/garage | CC0 |

### Models (`props.glb`, node `prop:<name>`)

| Node | Asset | Author | Source | Licence |
|---|---|---|---|---|
| `prop:rack` | Worn Metal Rack | Luca B | https://polyhaven.com/a/worn_metal_rack | CC0 |
| `prop:tool_cart` | Tool Cart | Savva Zakharov | https://polyhaven.com/a/tool_cart | CC0 |
| `prop:tool_chest` | Metal Tool Chest | John Hutcheson (model), Yann Kervran (rig) | https://polyhaven.com/a/metal_tool_chest | CC0 |
| `prop:tyre` | Old Tyre | MP | https://polyhaven.com/a/old_tyre | CC0 |
| `prop:barrel_red` | Barrel 01 | Jorge Camacho | https://polyhaven.com/a/Barrel_01 | CC0 |
| `prop:barrel_blue` | Barrel 03 | Serhii Khromov | https://polyhaven.com/a/barrel_03 | CC0 |
| `prop:vice` | Bench Vice 01 | Antanas Kep (model), Yann Kervran (rig) | https://polyhaven.com/a/bench_vice_01 | CC0 |
| `prop:wrench` | Combination Wrench | BKS | https://polyhaven.com/a/combination_wrench | CC0 |
| `prop:ratchet` | Ratchet Wrench | John Hutcheson | https://polyhaven.com/a/ratchet_wrench | CC0 |
| `prop:pliers` | Pliers | PierreB3D | https://polyhaven.com/a/pliers | CC0 |
| `prop:screwdriver` | Screwdriver | PierreB3D | https://polyhaven.com/a/screwdriver | CC0 |
| `prop:spray` | Lubricant Spray | James Ray Cock | https://polyhaven.com/a/lubricant_spray | CC0 |
| `prop:oil_can` | Small Oil Can 01 | Raven van de Werken | https://polyhaven.com/a/small_oil_can_01 | CC0 |
| `prop:pendant` | Hanging Industrial Lamp | Kuutti Siitonen | https://polyhaven.com/a/hanging_industrial_lamp | CC0 |
| `prop:wall_lamp` | Industrial Wall Lamp | Kuutti Siitonen | https://polyhaven.com/a/industrial_wall_lamp | CC0 |
| `prop:jerrycan` | Metal Jerrycan | Sean Buckley | https://polyhaven.com/a/metal_jerrycan | CC0 |

### Textures (`tex/<set>_{color,normal,rough}.webp`)

| Set | Asset | Author | Source | Licence |
|---|---|---|---|---|
| `floor` | Concrete 034 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Concrete034 | CC0 |
| `brick` | Painted Bricks 004 | ambientCG (Lennart Demes) | https://ambientcg.com/a/PaintedBricks004 | CC0 |
| `plate` | Diamond Plate 006 C | ambientCG (Lennart Demes) | https://ambientcg.com/a/DiamondPlate006C | CC0 |
| `corrugated` | Corrugated Steel 005 | ambientCG (Lennart Demes) | https://ambientcg.com/a/CorrugatedSteel005 | CC0 |
| `wood` | Wood 087 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Wood087 | CC0 |
| `cardboard` | Cardboard 002 | ambientCG (Lennart Demes) | https://ambientcg.com/a/Cardboard002 | CC0 |

Made in code, no third-party asset: the room's geometry, the workbench, the LED
strips, the roller door, the window, the spares' cartons and labels, the
placeholder wheel, the signs.

## Car

`web/assets/car.glb` and `web/assets/spares.glb`, built in Blender.

"Generic Toyama XR Sedan" (https://skfb.ly/oQIQH) by mk2design is licensed under Creative Commons Attribution (http://creativecommons.org/licenses/by/4.0/).

The model is modified: split into the parts the glasses name (wheels, mirrors,
headlamps, tail lights, brake discs, front fenders, rear wing, door handles,
exhaust, grille, doors, bonnet, boot), a damaged and a repaired version made of
twenty-one parts (the four wheels, both mirrors, both headlamps, both tail
lights, both front brake discs, both front fenders, the rear wing, the four
door handles, the exhaust and the grille), decimated, and its textures resized and recompressed. The raw download
is kept in `web/assets/source/`.

The app shows these credits in the HUD's Credits overlay (`web/hud/credits.ts`);
keep the two in step.

## Smart glasses

`web/assets/glasses.glb`, the glasses put on after the car arrives
(`web/world/glasses.ts`), made from a supplied `Glasses.glb` (a Blender
export) in Blender.

| Asset | Author | Source | Licence |
|---|---|---|---|
| Glasses | not recorded | supplied to the team as `Glasses.glb` | not recorded: to be confirmed before release |
