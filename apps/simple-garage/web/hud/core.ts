// The HUD's gaze focus: which part or box the technician is looking at, held a
// moment so a passing glance does not count. Plain TypeScript with no DOM,
// WebGL or clock of its own: every call carries `now` (ms), so the timing is
// testable. perception.ts feeds it from the world.
import { getPart, type PartId } from "../../shared/parts.ts";

/** Where a spare is: in its place on the shelf (or the wheel stand), or put down somewhere by the technician. */
export type BoxLocation = "shelf" | "floor";

export const TIMING = {
  /** The gaze must rest on one part this long before it becomes the focused part. */
  focusDwellMs: 250,
  /** Focus survives this long without the gaze on it (pointer crossing a gap). */
  focusGraceMs: 600,
} as const;

export type GazePartEvent = { type: "gaze_part"; partId: PartId; name: string; at: number };
export type GazeStockEvent = { type: "gaze_stock"; stockId: string; location: BoxLocation; at: number };
/** The glasses' motion sensor: the technician crouched or stood up (held a moment). */
export type CrouchEvent = { type: "crouch"; crouching: boolean; at: number };
/** The technician walked to a new place and stayed there ("at the parts shelf, in front of bay 1"). */
export type WalkEvent = { type: "walk"; place: string; at: number };
export type HudEvent = GazePartEvent | GazeStockEvent;

export class HudCore {
  focused: PartId | null = null;
  /** The focused box (a stock item id). Never set together with `focused`. */
  focusedStock: string | null = null;
  /** The gaze is resting on a part or box (the reticle tightens). */
  dwelling = false;

  /** The focus target as one key: a part id, or "stock:<id>". */
  private focusKey: string | null = null;
  private candidate: string | null = null;
  private candidateSince = 0;
  private lastOnFocused = 0;
  private listeners = new Set<(event: HudEvent) => void>();

  /** `location`: where a box is (null: not in the world). */
  constructor(private readonly location: (stockId: string) => BoxLocation | null = () => null) {}

  subscribe(listener: (event: HudEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: HudEvent) {
    for (const listener of this.listeners) listener(event);
  }

  /** Call every frame with the part or box the gaze is on (or null, null). */
  updateGaze(now: number, part: PartId | null, stock: string | null = null) {
    const target = part ?? (stock ? `stock:${stock}` : null);
    this.dwelling = target !== null && (target === this.focusKey || target === this.candidate);
    if (target === null) {
      this.candidate = null;
      this.dwelling = false;
      if (this.focusKey && now - this.lastOnFocused >= TIMING.focusGraceMs) this.setFocus(null, null);
      return;
    }
    if (target === this.focusKey) {
      this.lastOnFocused = now;
      this.candidate = null;
      this.dwelling = true;
      return;
    }
    if (target !== this.candidate) {
      this.candidate = target;
      this.candidateSince = now;
    }
    this.dwelling = true;
    if (now - this.candidateSince >= TIMING.focusDwellMs) {
      this.setFocus(part, part ? null : stock);
      this.lastOnFocused = now;
      this.candidate = null;
      if (part) this.emit({ type: "gaze_part", partId: part, name: getPart(part).name, at: now });
      else if (stock) {
        const location = this.location(stock);
        if (location) this.emit({ type: "gaze_stock", stockId: stock, location, at: now });
      }
    }
  }

  private setFocus(part: PartId | null, stock: string | null) {
    this.focused = part;
    this.focusedStock = stock;
    this.focusKey = part ?? (stock ? `stock:${stock}` : null);
  }

  /** Forget what they were looking at (the sandbox was reset). */
  reset() {
    this.setFocus(null, null);
    this.candidate = null;
    this.dwelling = false;
  }
}

export type FocusInfo = { partId: PartId; name: string };

export function focusInfo(id: PartId): FocusInfo {
  return { partId: id, name: getPart(id).name };
}
