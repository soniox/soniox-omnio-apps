// The meeting point of the HUD and the voice assistant. The HUD attaches its
// perception (what the glasses see); the assistant reads it for `look` and
// the event stream, and puts its pointers here for the HUD to draw
// (hud/guide.ts). No React, no DOM.
import { fittedBoxes, type JobState } from "../../shared/job.ts";
import type { PartId } from "../../shared/parts.ts";
import { EMPTY_MODEL, type HudModel } from "../hud/logic.ts";
import type { CrouchEvent, WalkEvent } from "../hud/core.ts";
import type { Perception } from "../hud/perception.ts";
import type { World } from "../world/world.ts";

/** Something the assistant can point at. */
export type PointTarget = { kind: "part"; partId: PartId } | { kind: "box"; boxId: string };

export type Pointer = { key: string; target: PointTarget; label: string };

export const MAX_POINTERS = 3;

export const pointerKey = (t: PointTarget) => (t.kind === "part" ? `part:${t.partId}` : `box:${t.boxId}`);

export class HudBridge {
  world: World | null = null;
  perception: Perception | null = null;
  model: () => HudModel = () => EMPTY_MODEL;
  pointers: Pointer[] = [];

  private frameListeners = new Set<() => void>();
  private noticeListeners = new Set<(notice: { text: string; warn: boolean }) => void>();
  private motionListeners = new Set<(event: CrouchEvent | WalkEvent) => void>();
  private detachPerception: (() => void) | null = null;

  attach(world: World, perception: Perception, model: () => HudModel) {
    this.detach();
    this.world = world;
    this.perception = perception;
    this.model = model;
    this.detachPerception = perception.onUpdate(() => {
      for (const listener of this.frameListeners) listener();
    });
  }

  detach() {
    this.detachPerception?.();
    this.detachPerception = null;
    this.world = null;
    this.perception = null;
    this.model = () => EMPTY_MODEL;
  }

  /** Called every frame while the HUD is attached. */
  onFrame(listener: () => void): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  /** A toast for the HUD. */
  notice(text: string, warn = false) {
    for (const listener of this.noticeListeners) listener({ text, warn });
  }

  onNotice(listener: (notice: { text: string; warn: boolean }) => void): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  /** The technician crouched, stood up or walked somewhere (voice/events.ts MotionPolicy). */
  reportMotion(event: CrouchEvent | WalkEvent) {
    for (const listener of this.motionListeners) listener(event);
  }

  onMotion(listener: (event: CrouchEvent | WalkEvent) => void): () => void {
    this.motionListeners.add(listener);
    return () => this.motionListeners.delete(listener);
  }

  /** Add a pointer (or relabel the same target); the oldest goes when there are too many. */
  point(target: PointTarget, label: string): Pointer {
    const key = pointerKey(target);
    const pointer = { key, target, label };
    this.pointers = [...this.pointers.filter((p) => p.key !== key), pointer].slice(-MAX_POINTERS);
    return pointer;
  }

  /**
   * Take down the pointers that have done their job: one on a box once it is
   * picked (or fitted), one on a part once it is fixed. Called on every change of the job.
   */
  settle(job: JobState): void {
    this.pointers = this.pointers.filter((p) => (p.target.kind === "box" ? p.target.boxId !== job.held && !fittedBoxes(job).includes(p.target.boxId) : !job.fixed.includes(p.target.partId)));
  }

  clearPointers(): number {
    const n = this.pointers.length;
    this.pointers = [];
    return n;
  }
}
