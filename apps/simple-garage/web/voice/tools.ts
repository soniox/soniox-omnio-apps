// The guide's function tools, run in the browser: look, report_fault,
// check_part_number, point_at, clear_pointers, job_status and raise_annoyance
// (the guide's own: the technician ignored what it told them) (no hang-up: the
// guide is always on). No result tells a faulty part from a sound one unless
// the glasses have marked it or it is fixed (tests/leaks.test.ts).
// Results are short, for a listener. A failure throws, so Omnio records it as
// an error. Pure apart from the deps; tested in tests/voice-tools.test.ts.
import { InteractionToolError } from "@soniox/client";
import { duration, emptyPlaces, itemWords, jobCard, type JobState, looseBoxes, originalOf, progress, shelfBoxes, toClear } from "../../shared/job.ts";
import { getPart, isPartId, type PartId } from "../../shared/parts.ts";
import { boxById, lookAlikes, normalise, placeWords, type Spare, spareOf } from "../../shared/spares.ts";
import type { PointTarget } from "./bridge.ts";
import { type Annoyance, level } from "./annoyance.ts";

export type ToolDeps = {
  job(): JobState;
  /** The technician reported this part as faulty: remember it, and mark it found if it is a fault (the job store's found, by voice). */
  report(partId: PartId): void;
  /** The parts the technician has reported, in order (any part; cleared on Reset). */
  reported(): readonly PartId[];
  /** The look result, or null when the glasses (HUD) are not ready. */
  look(): unknown;
  /** Put a pointer up; null when the target does not exist in the world. */
  point(target: PointTarget, label: string): { inView: boolean; direction: string } | null;
  clearPointers(): number;
  now(): number;
  /** The technician ignored the guide: raise the annoyance (web/index.tsx, voice/annoyance.ts); the new score. */
  annoy?(why: string, severity: "minor" | "major"): Annoyance;
};

/** The part of the SDK's tool call the handlers use. */
export type ToolCall = { stopAfterPlayback(): void };

/** Thrown for a failed tool; its message is what Omnio reads as the error. */
export class ToolFailure extends InteractionToolError {}

export type Handler = (args: any, call?: ToolCall) => Promise<unknown> | unknown;

/**
 * A spare as the assistant hears of it: where it is now in plain words (on the shelf or in the wheel stand, in the
 * technician's hand, put down somewhere in the garage, or fitted to the car), and its box id while it can be pointed at.
 */
function spareView(job: JobState, spare: Spare) {
  const present = shelfBoxes(job);
  const box = present.find((b) => b.partNumber === spare.partNumber);
  const view = { part_number: spare.partNumber, name: spare.name };
  if (box) return { ...view, where: placeWords(box, present), box_id: box.id };
  if (job.held && boxById(job.held)?.partNumber === spare.partNumber) return { ...view, where: "in the technician's hand" };
  const loose = looseBoxes(job).find((b) => b.partNumber === spare.partNumber);
  if (loose) return { ...view, where: "taken off the shelf and put down somewhere in the garage", box_id: loose.id };
  return { ...view, where: "fitted to the car" };
}

/** Where a part's own spare is now, in words, and its box id while it can be pointed at; no number (events and job_status). */
export function spareWhere(job: JobState, partId: PartId): { where: string; box_id?: string } {
  const spare = spareOf(getPart(partId).serial ?? "");
  if (!spare) return { where: "not in stock" };
  const { where, box_id } = spareView(job, spare) as { where: string; box_id?: string };
  return box_id ? { where, box_id } : { where };
}

/** The answer for a part number: the spare that has it, and the spares one misread away. */
function checkNumber(job: JobState, raw: string) {
  const number = normalise(raw);
  const spare = spareOf(number);
  const near = lookAlikes(number).filter((s) => s.partNumber !== number);
  return {
    part_number: number,
    spare: spare ? spareView(job, spare) : "no spare with this part number",
    ...(near.length ? { one_misread_away: near.map((s) => spareView(job, s)) } : {}),
  };
}

/** What is in the technician's hand: a spare by its look and where it stood, a part off the car by name; never a number. */
export function inHandWords(job: JobState): string {
  return job.held ? itemWords(job, job.held) : "nothing";
}

/** What is left to clear away, not counting what is in hand. */
export const pendingCleanup = (state: JobState) => toClear(state).filter((item) => item !== state.held);

/**
 * What is left to clear away, in words (`skipHeld`: not what is in hand): a broken part into the scrap bin, a
 * spare back in its place, a good part back on the car.
 */
export function cleanupWords(state: JobState, skipHeld = false): string {
  const items = skipHeld ? pendingCleanup(state) : toClear(state);
  return items
    .map((item) => {
      const own = originalOf(item);
      if (own && state.faults.includes(own)) return `the broken ${getPart(own).name} (${own}) into the scrap bin by the right wall`;
      if (own) return `the ${getPart(own).name} (${own}) back on the car`;
      return `${itemWords(state, item)} back in its place`;
    })
    .join("; ");
}

/**
 * The job as the guide reads it, without the clock: each complaint (open; marked faulty by the glasses, with the
 * part and where its spare is; or fixed), what is in hand, what is off the car, what is left to clean up, the parts
 * reported. job_status and the "job" state.
 */
export function jobView(job: JobState, reportedIds: readonly PartId[]) {
  const p = progress(job);
  const reported = reportedIds.filter((id) => !job.fixed.includes(id));
  return {
    fixed: `${p.fixed} of ${p.total}`,
    // an open row says nothing about which part drew it
    complaints: jobCard(job).map((row) =>
      !row.partId
        ? { complaint: row.complaint, status: "open" }
        : row.status === "fixed"
          ? { complaint: row.complaint, status: `fixed: ${getPart(row.partId).name}` }
          : { complaint: row.complaint, status: `marked faulty by the glasses: ${getPart(row.partId).name}`, spare: spareWhere(job, row.partId) },
    ),
    reported_by_the_technician: reported.length ? reported.map((id) => getPart(id).name) : "none",
    in_hand: inHandWords(job),
    off_the_car: emptyPlaces(job).length ? emptyPlaces(job).map((id) => getPart(id).name) : "nothing",
    // the job is done only once this is "nothing" (the job card's "Clean up" row)
    to_clean_up: toClear(job).length ? cleanupWords(job) : "nothing",
  };
}

export function createToolHandlers(deps: ToolDeps): Record<string, Handler> {
  const handlers: Record<string, Handler> = {};
  handlers.look = () => {
    const seen = deps.look();
    if (!seen) throw new ToolFailure("The glasses' view is not ready yet.");
    return seen;
  };

  // The same answer for any part not fixed: a fault and a sound part read alike.
  handlers.report_fault = (raw: unknown) => {
    const id = (raw as { partId?: unknown } | null)?.partId;
    if (!isPartId(id)) throw new ToolFailure(`There is no part "${String(id ?? "")}". Use a part id from the tool's list.`);
    const part = getPart(id);
    if (deps.job().fixed.includes(id)) return { part: part.name, note: "Already fixed." };
    deps.report(id);
    return { noted: `the technician reports the ${part.name} as faulty`, next: "If the glasses confirm it, an event tells you, with where its spare is." };
  };

  handlers.check_part_number = (raw: unknown) => {
    const text = String((raw as { partNumber?: unknown } | null)?.partNumber ?? "").trim();
    if (!text) throw new ToolFailure("Give the part number, e.g. KT-4061.");
    return checkNumber(deps.job(), text);
  };

  handlers.job_status = () => {
    const job = deps.job();
    return {
      ...jobView(job, deps.reported()),
      time: job.finishedAt === null ? `${duration(deps.now() - job.startedAt)} so far` : `complete in ${duration(job.finishedAt - job.startedAt)}`,
    };
  };

  handlers.point_at = (raw: unknown) => {
    const args = (raw ?? {}) as { partId?: string; boxId?: string; partNumber?: string; label?: string };
    if ([args.partId, args.boxId, args.partNumber].filter(Boolean).length !== 1) throw new ToolFailure("Give exactly one of partId, boxId or partNumber.");
    let target: PointTarget;
    let label: string;
    if (args.partNumber) {
      const number = normalise(args.partNumber);
      const box = shelfBoxes(deps.job()).find((b) => b.partNumber === number);
      if (!box) throw new ToolFailure(spareOf(number) ? `${number} is not on the shelf or in the wheel stand: ${spareView(deps.job(), spareOf(number)!).where}.` : `There is no spare ${number}.`);
      target = { kind: "box", boxId: box.id };
      label = "this one";
    } else if (args.partId) {
      if (!isPartId(args.partId)) throw new ToolFailure(`There is no part "${args.partId}" on this car.`);
      target = { kind: "part", partId: args.partId };
      label = getPart(args.partId).name;
    } else {
      target = { kind: "box", boxId: String(args.boxId) };
      label = "this one";
    }
    if (args.label?.trim()) label = args.label.trim().slice(0, 40);
    const placed = deps.point(target, label);
    if (!placed) throw new ToolFailure(target.kind === "box" ? `Box ${target.boxId} is not on the shelf or in the wheel stand.` : `The ${label} cannot be pointed at.`);
    return { pointing_at: label, in_view: placed.inView, direction: placed.direction };
  };

  handlers.clear_pointers = () => ({ cleared: deps.clearPointers() });

  handlers.raise_annoyance = (raw: unknown) => {
    const args = (raw ?? {}) as { ignored?: unknown; severity?: unknown };
    const why = String(args.ignored ?? "").trim().replace(/\s+/g, " ").slice(0, 100);
    if (!why) throw new ToolFailure("Say what they ignored, e.g. \"left the broken disc on the floor after being told to bin it\".");
    if (!deps.annoy) throw new ToolFailure("The annoyance is not kept here.");
    const now = deps.annoy(why, args.severity === "major" ? "major" : "minor");
    const l = level(now.score);
    return { annoyance: `${now.score}/10, ${l.name}`, tone: l.tone, next: "Say it in that tone, one short line, and repeat what they have to do." };
  };

  return handlers;
}
