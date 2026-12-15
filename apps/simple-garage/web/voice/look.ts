// What the glasses see, put into words for the assistant: the `look` tool and
// the input of the event policy. Parts by name, spares by their look and place,
// fixed parts as fixed; never a part number, a fault or a found mark (the
// glasses read no numbers; the tags show them to the technician only).
import { getPart, type PartId } from "../../shared/parts.ts";
import { placeWords, takenWords } from "../../shared/spares.ts";
import type { HudModel } from "../hud/logic.ts";
import type { Perception } from "../hud/perception.ts";
import { CAR_DIMS, PLACES } from "../world/layout.ts";

/** Where the technician stands, in the words of the garage. x, z in the world frame (see layout.ts). */
export function standingAt(x: number, z: number): string {
  if (x < -6) return "outside, in front of the garage door";
  if (z < -3 && x > PLACES.shelf.xMax + 0.2 && x <= PLACES.shelf.xMax + 2) return "at the wheel stand, right of the parts shelf";
  if (z < -3 && x >= PLACES.shelf.xMin - 0.4 && x <= PLACES.shelf.xMax + 0.2) {
    const rack = Math.min(3, Math.max(1, Math.floor((x - (PLACES.shelf.xMax - 3 * 1.25)) / 1.25) + 1));
    return `at the parts shelf, in front of the ${["left", "middle", "right"][rack - 1]} rack`;
  }
  if (z > 3.3 && x >= PLACES.workbench.xMin - 0.5 && x <= PLACES.workbench.xMax + 0.5) return "at the workbench";
  const { noseX, tailX, width, frontAxleX, rearAxleX } = CAR_DIMS;
  const ahead = Math.abs(z) < width / 2 + 0.1;
  if (ahead && x > noseX - 0.3 && x < noseX + 1.1) return "at the front of the car";
  if (ahead && x < tailX + 0.3 && x > tailX - 1.1) return "behind the car";
  const along = x > frontAxleX * 0.7 ? "front" : x < rearAxleX * 0.7 ? "rear" : "middle";
  const side = z < 0 ? "left" : "right";
  const near = x < noseX + 1.1 && x > tailX - 1.1 && Math.abs(z) < width / 2 + 1.5;
  if (!near) return x < -3 ? "near the garage door" : `in the garage, ${side === "left" ? "on the shelf side" : "on the workbench side"}`;
  if (along === "middle") return `beside the car, ${side === "left" ? "driver's (left) side" : "passenger's (right) side"}`;
  return `by the car's ${along}-${side}`;
}

/** The focus, as the event policy sees it: a part by name, a box by its look and place. Never a read, never a fault. */
export type FocusView = { kind: "part"; partId: PartId; name: string; fixed: boolean } | { kind: "box"; boxId: string; words: string } | null;

/**
 * Where a box stands among the boxes still in their places, in words ("the Ferrant lamp with the yellow tag, third
 * from the left on ..."); one put down somewhere, by where it stood.
 */
const boxWords = (model: HudModel, id: string) => {
  const box = model.boxes.get(id);
  if (!box) return "a box";
  const inPlace = [...model.boxes.values()].filter((b) => !model.loose.has(b.id));
  return model.loose.has(id) ? `${takenWords(box, inPlace)}, put down in the garage` : placeWords(box, inPlace);
};

export function focusView(perception: Perception, model: HudModel): FocusView {
  const { state } = perception;
  if (state.focus) {
    const id = state.focus.partId;
    return { kind: "part", partId: id, name: getPart(id).name, fixed: model.fixed.has(id) };
  }
  const box = state.focusStock;
  if (box) return { kind: "box", boxId: box.stockId, words: boxWords(model, box.stockId) };
  return null;
}

/**
 * The `look` tool's answer. `partsInView`: the car's parts in the field of view, nearest first (the
 * caller decides; never in registry order). Boxes in view are the labels the glasses detect, by
 * their look and place only.
 */
export function buildLook(perception: Perception, model: HudModel, eye: { x: number; z: number }, partsInView: readonly PartId[] = []) {
  const { state } = perception;
  const focus = focusView(perception, model);
  let focused: Record<string, unknown> | null = null;
  if (focus?.kind === "part") focused = { part: focus.name, partId: focus.partId, ...(focus.fixed ? { job: "fixed" } : {}) };
  else if (focus?.kind === "box") focused = { spare: focus.words, box_id: focus.boxId };

  const parts = partsInView.slice(0, 8).map((id) => (model.fixed.has(id) ? `${getPart(id).name} (fixed)` : getPart(id).name));
  const spares: Record<string, unknown>[] = [];
  for (const id of state.sparesInView) {
    if (!model.boxes.has(id) || spares.length >= 6) continue;
    spares.push({ spare: boxWords(model, id), box_id: id });
  }

  return {
    standing: standingAt(eye.x, eye.z),
    crouching: state.crouching,
    in_hand: model.held
      ? `${takenWords(model.held, [...model.boxes.values()].filter((b) => !model.loose.has(b.id)))} (${model.held.id})`
      : model.heldPart
        ? `the ${getPart(model.heldPart).name} (${model.heldPart}), off the car`
        : "nothing",
    gaze: !state.gazeActive ? "lost (the glasses can't see the eyes)" : focus ? "resting on the focus" : "moving, nothing in focus",
    focus: focused,
    parts_in_view: parts,
    spares_in_view: spares,
    note: "The glasses read no part numbers: the number of a spare is on its tag, for the technician to read out.",
  };
}
