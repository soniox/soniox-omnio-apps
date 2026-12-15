// The HUD's decisions, as pure functions: what the job says about boxes and
// parts, when looking at a fault finds it, and the job card.
// No DOM, no clock; tested in tests/hud-logic.test.ts.
import { emptyPlaces, FOUND_DWELL_MS, findsFault, jobCard, type JobState, looseBoxes, originalOf, shelfBoxes, toClear } from "../../shared/job.ts";
import { getPart, isCandidate, type PartId } from "../../shared/parts.ts";
import { boxById, type ShelfBox, type SpareLook } from "../../shared/spares.ts";

// ── What the job says ─────────────────────────────────────────────────────

export type HudModel = {
  /** The spares in the world, by id: in their place, or put down somewhere (`loose`). Not in hand, not fitted. */
  boxes: Map<string, ShelfBox>;
  /** Of `boxes`, those put down somewhere. */
  loose: Set<string>;
  found: Set<PartId>;
  fixed: Set<PartId>;
  /** The spare in the technician's hand. */
  held: ShelfBox | null;
  /** The car part's original in the technician's hand. */
  heldPart: PartId | null;
  /** Car parts whose original is off the car. */
  removed: Set<PartId>;
  /** Places on the car with nothing in them. */
  empty: Set<PartId>;
};

export const EMPTY_MODEL: HudModel = { boxes: new Map(), loose: new Set(), found: new Set(), fixed: new Set(), held: null, heldPart: null, removed: new Set(), empty: new Set() };

export function buildModel(job: JobState): HudModel {
  const loose = looseBoxes(job);
  return {
    boxes: new Map([...shelfBoxes(job), ...loose].map((b) => [b.id, b])),
    loose: new Set(loose.map((b) => b.id)),
    found: new Set(job.found),
    fixed: new Set(job.fixed),
    held: job.held ? boxById(job.held) : null,
    heldPart: originalOf(job.held),
    removed: new Set(job.removed),
    empty: new Set(emptyPlaces(job)),
  };
}

/** The callout's mark on a focused part: "fixed", "fault found", "off the car", or nothing. */
export function partMark(model: HudModel, partId: PartId): string | null {
  if (model.fixed.has(partId)) return "fixed";
  if (model.found.has(partId)) return "fault found";
  if (model.removed.has(partId)) return "off the car";
  return null;
}

export type CardRow = { complaint: string; status: "open" | "found" | "fixed"; part: string | null };

/** The job card: the customer's complaints, each with how far it has got. The part is named once found. */
export function cardRows(job: JobState): CardRow[] {
  return jobCard(job).map((row) => ({ complaint: row.complaint, status: row.status, part: row.partId ? getPart(row.partId).name : null }));
}

/** The job card's last row while anything is left to clear away (a broken part to bin, things lying about): "2 parts". */
export function cleanupCount(job: JobState): string | null {
  const n = toClear(job).length;
  return n ? `${n} part${n === 1 ? "" : "s"}` : null;
}

// ── Finding a fault ───────────────────────────────────────────────────────

/**
 * Decides when looking at a fault finds it: the focus has rested on it FOUND_DWELL_MS, close enough
 * (within FOUND_RANGE_M). Returns the part once, then null.
 */
export class FoundTracker {
  private candidate: PartId | null = null;
  private since = 0;

  tick(now: number, job: JobState, focus: PartId | null, distance: number | null): PartId | null {
    if (focus !== this.candidate) {
      this.candidate = focus;
      this.since = now;
    }
    if (!focus || now - this.since < FOUND_DWELL_MS) return null;
    return findsFault(job, focus, distance) ? focus : null;
  }

  reset() {
    this.candidate = null;
  }
}

// ── The HUD's scale ───────────────────────────────────────────────────────

export const HUD_SCALE_MIN = 1.15;
export const HUD_SCALE_MAX = 1.6;

/**
 * One factor for every size in the HUD. 1.15 at a view width of 1280 px or
 * less, growing linearly to 1.6 at 2560 px, capped there. `?hud=<number>`
 * overrides it (for recordings).
 */
export function hudScale(viewWidth: number, search = ""): number {
  const raw = new URLSearchParams(search).get("hud");
  const forced = raw === null || raw.trim() === "" ? NaN : Number(raw);
  if (Number.isFinite(forced) && forced > 0) return Math.min(4, Math.max(0.4, forced));
  const t = Math.min(1, Math.max(0, (viewWidth - 1280) / (2560 - 1280)));
  return HUD_SCALE_MIN + (HUD_SCALE_MAX - HUD_SCALE_MIN) * t;
}

// ── The hands' prompt ─────────────────────────────────────────────────────

/** Hands reach a part from about this far (m). */
export const ARM_REACH = 2.5;

/** The thing in focus, as the prompt sees it: only what the glasses know. */
export type PromptFocus =
  | { kind: "box"; boxId: string; /** What it looks like ("lamp", "wheel"): its shape, never its number. */ what: SpareLook; distance: number | null }
  | {
      kind: "part";
      partId: PartId;
      /** On the car, its empty place on the car (the outline), or the part itself taken off and put down. */
      place: "car" | "empty" | "loose";
      mark: string | null;
      distance: number | null;
    }
  | null;

/** What the gaze is on that is no part or spare: the scrap bin, or a spare's empty place (its outline). */
export type AimFocus = { kind: "bin"; distance: number } | { kind: "home"; boxId: string; distance: number };

/**
 * The prompt under the reticle on the bin or a spare's empty place. The bin takes a broken part (the glasses
 * know it broken once marked or replaced); an empty place takes its own spare back. Null: nothing to say.
 */
export function aimPrompt(model: HudModel, aim: AimFocus): HandsPrompt | null {
  const far = aim.distance > ARM_REACH;
  if (aim.kind === "bin") {
    if (!model.held && !model.heldPart) return { key: null, text: "Scrap bin", detail: "broken parts only", tone: "warn" };
    if (model.held) return { key: null, text: "A new spare does not go in the bin", detail: "fit it, or put it back where it came from", tone: "stop" };
    if (far) return { key: null, text: "Step closer to the bin", detail: null, tone: "warn" };
    const name = getPart(model.heldPart!).name;
    if (model.found.has(model.heldPart!) || model.fixed.has(model.heldPart!)) return { key: "click", text: `bin the ${name}`, detail: null, tone: "go" };
    return { key: "click", text: `bin the ${name}`, detail: "not marked broken: a good part is refused", tone: "warn" };
  }
  if (!model.held) return model.heldPart ? { key: null, text: "A spare's place", detail: "the part goes on the car", tone: "stop" } : null;
  if (model.held.id !== aim.boxId) return { key: null, text: "Another spare's place", detail: `${model.held.partNumber} goes back where it came from`, tone: "stop" };
  if (far) return { key: null, text: "Step closer to put it back", detail: null, tone: "warn" };
  return { key: "click", text: `put ${model.held.partNumber} back`, detail: null, tone: "go" };
}

/**
 * The prompt on the thing in focus: what a click would do ("pick up the lamp", "take off", "fit WH-1565"), or,
 * when it would be refused as far as the glasses can tell, why ("Take the … off first"). The glasses read no
 * numbers: whether a spare is the right one, the fit itself says. `tone`: "go" when the click acts, "warn" when
 * it is out of reach, "stop" when it would be refused. With something in hand, a click anywhere else puts it
 * down (the job card says so). Null: no prompt.
 */
export type HandsPrompt = { key: "click" | null; text: string; detail: string | null; tone: "go" | "warn" | "stop" };

export function handsPrompt(model: HudModel, focus: PromptFocus): HandsPrompt | null {
  if (!focus) return null;
  const inHand = model.held?.partNumber ?? (model.heldPart ? getPart(model.heldPart).name : null);
  const far = focus.distance !== null && focus.distance > ARM_REACH;
  if (focus.kind === "box") {
    if (inHand) return null;
    if (far) return { key: null, text: "Step closer to pick it up", detail: null, tone: "warn" };
    return { key: "click", text: `pick up the ${focus.what}`, detail: null, tone: "go" };
  }
  const id = focus.partId;
  const name = getPart(id).name;
  if (focus.place === "loose") {
    if (inHand) return null;
    return far ? { key: null, text: "Step closer to pick it up", detail: null, tone: "warn" } : { key: "click", text: "pick up", detail: null, tone: "go" };
  }
  if (!isCandidate(id)) return null;
  if (!inHand) {
    if (focus.place === "empty") return null;
    return far ? { key: null, text: "Step closer to take it off", detail: null, tone: "warn" } : { key: "click", text: "take off", detail: null, tone: "go" };
  }
  if (focus.place === "car") return { key: null, text: `Take the ${name} off first`, detail: "a click puts down what is in hand", tone: "stop" };
  if (far) return { key: null, text: "Step closer to fit it", detail: null, tone: "warn" };
  if (model.heldPart) {
    return model.heldPart === id ? { key: "click", text: "fit it back", detail: null, tone: "go" } : { key: null, text: `The ${inHand} goes in its own place`, detail: null, tone: "stop" };
  }
  return { key: "click", text: `fit ${model.held!.partNumber}`, detail: null, tone: "go" };
}
