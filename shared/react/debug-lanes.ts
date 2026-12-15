// The Timeline tab's layout: the message log as two lanes, what Omnio sends and what the
// user and the app do, down one time axis. What is said is a bar, as long as it lasts, with its
// messages as ticks on it; any other message, or a tool call, is a mark.
import type { ConversationLogEntry } from "@soniox/client";
import type { FeedItem } from "./debug-feed.ts";

export type Lane = "omnio" | "user";
/** `seq`: the message of the log it leads to. Times in ms. */
export type Bar = { seq: number; lane: Lane; from: number; to: number; text: string; cancelled?: boolean; heard?: Heard };
/** How much of a cancelled output the user heard, as the server tells in message `seq`: the text heard, and the rest of it. */
export type Heard = { seq: number; text: string; rest: string; percent: number };
/** `to`: the end of a tool call. `detail`: the content of a tool's result. */
export type Mark = { seq: number; lane: Lane; type: string; at: number; to?: number; output?: Bar; text: string; bad?: boolean; detail?: string };
export type Tick = { seq: number; lane: Lane; type: string; at: number };
export type Lanes = { bars: Bar[]; marks: Mark[]; ticks: Tick[] };

/** Splits an output's text after the part heard, which the server may space differently. */
export function heardOf(seq: number, full: string, heard: string): Heard {
  const bare = heard.replace(/\s/g, "");
  let end = 0;
  for (let i = 0; i < bare.length && end < full.length; end++) if (!/\s/.test(full[end]!)) i++;
  // A text that isn't the start of the output's: all that is known is what it says.
  if (full.slice(0, end).replace(/\s/g, "") !== bare) return { seq, text: heard, rest: "", percent: Math.min(100, Math.round((heard.length / Math.max(1, full.length)) * 100)) };
  return { seq, text: full.slice(0, end), rest: full.slice(end).trim(), percent: full ? Math.round((end / full.length) * 100) : 0 };
}

export function lanesOf(log: readonly ConversationLogEntry[]): Lanes {
  const bars: Bar[] = [];
  const marks: Mark[] = [];
  const ticks: Tick[] = [];
  const outputs = new Map<string, Bar>();
  const playing = new Set<Bar>();
  const tools = new Map<string, Mark>();
  const answered = new Set<string>();
  let speech: Bar | null = null;

  for (const { seq, at, dir, connection, message: logged } of log) {
    const message = logged as { type: string; [key: string]: unknown };
    const { type } = message;
    const tick = (lane: Lane) => ticks.push({ seq, lane, type, at });
    const output = () => outputs.get(`${connection}/${message.output_index}`);
    switch (`${dir} ${type}`) {
      case "in user_hearing": {
        const text = `${message.final ?? ""}${message.nonfinal ?? ""}`;
        if (text) {
          if (!speech) bars.push((speech = { seq, lane: "user", from: at, to: at, text }));
          speech.text = text;
          speech.to = at;
        } else speech = null;
        tick("user");
        continue;
      }
      case "in user_input":
        // What is typed comes as `user_hearing` too, and may be merged with what is being said.
        if (speech) {
          Object.assign(speech, { seq, to: at, text: String(message.text) });
          speech = null;
        } else bars.push({ seq, lane: "user", from: at, to: at, text: String(message.text) });
        continue;
      case "in agent_output_start": {
        const bar: Bar = { seq, lane: "omnio", from: at, to: at, text: "" };
        bars.push(bar);
        outputs.set(`${connection}/${message.output_index}`, bar);
        tick("omnio");
        continue;
      }
      case "in agent_output_text":
      case "in agent_output_text_end":
      case "in agent_output_end":
      case "in agent_output_heard":
      case "out position":
      case "in playback_position": {
        const bar = output();
        if (bar) {
          if (type === "agent_output_text") bar.text += String(message.text);
          if (type === "agent_output_heard") bar.heard = heardOf(seq, bar.text, String(message.text));
          if (type === "agent_output_text_end") bar.text = String(message.text);
          // The bar lasts as long as the output plays, which the position reports tell. An
          // output waits for the one before it to finish.
          if (typeof message.played_s === "number" && !playing.has(bar)) {
            playing.add(bar);
            bar.from = Math.max(bar.from, at - message.played_s * 1000);
          }
          if (!bar.cancelled) bar.to = Math.max(bar.to, at);
        }
        tick("omnio");
        continue;
      }
      // Too many to show: the bar of their output and the position reports tell when it plays.
      case "in agent_output_audio":
        continue;
      case "in agent_output_cancel": {
        const bar = output();
        if (bar) Object.assign(bar, { cancelled: true, to: at });
        marks.push({ seq, lane: "omnio", type, at, text: String(message.cause ?? ""), output: bar });
        continue;
      }
      case "in tool_start":
      case "in tool_call":
      case "in tool_pending":
      case "in tool_cancel":
      case "in tool_result": {
        const id = String(message.call_id);
        const call = tools.get(id);
        if (!call && message.name !== undefined) {
          const mark: Mark = { seq, lane: "omnio", type, at, to: at, text: String(message.name) };
          marks.push(mark);
          tools.set(id, mark);
          continue;
        }
        if (call) call.to = at;
        // The result of a tool the app ran is the app's own message; this is the only one of the others.
        if (type === "tool_result" && call && !answered.has(id)) {
          const bad = message.status !== "ok";
          marks.push({ seq, lane: "omnio", type, at, text: call.text, bad, detail: String(message.output ?? "") });
          continue;
        }
        tick("omnio");
        continue;
      }
    }
    if (type === "tool_result") {
      const id = String(message.call_id);
      answered.add(id);
      const bad = message.error !== undefined;
      marks.push({ seq, lane: "user", type, at, text: tools.get(id)?.text ?? "", bad, detail: String(message.error ?? message.result ?? "") });
      continue;
    }
    const text = message.name ?? message.content ?? message.text ?? message.reason ?? message.error_type ?? "";
    marks.push({ seq, lane: dir === "in" ? "omnio" : "user", type, at, text: String(text), bad: /^error$|_rejected$/.test(type) });
  }
  return { bars, marks, ticks };
}

/** What no message of the log tells: an error, the loss of the connection (`lost`), or its return (`back`). */
export type Note = { key: string; at: number; type: "error" | "lost" | "back"; text: string };
/** A time without a connection that works. `to`: when it was back, or the last attempt failed; not set while it reconnects. */
export type Gap = { from: number; to?: number; back: boolean };

/** The errors of the feed, and its interruptions and reconnects. */
export function notesOf(feed: readonly FeedItem[]): { notes: Note[]; gaps: Gap[] } {
  const notes: Note[] = [];
  const gaps: Gap[] = [];
  let gap: Gap | null = null;
  let attempts = 0;
  for (const item of [...feed].sort((a, b) => a.at - b.at)) {
    if (item.kind !== "status" && item.kind !== "error") continue;
    const { key, at, phase } = item;
    // A rejected message is a mark already.
    if (item.kind === "error" && !item.message?.endsWith("_rejected")) notes.push({ key, at, type: "error", text: item.text });
    if (phase === "interrupted" || phase === "reconnecting") {
      if (!gap) {
        gaps.push((gap = { from: at, back: false }));
        attempts = 0;
      }
      // The connection or the attempt before ended, but this attempt goes on.
      delete gap.to;
      notes.push({ key, at, type: "lost", text: phase === "interrupted" ? "Connection interrupted" : attempts++ ? "Reconnecting again" : "Reconnecting" });
    } else if ((phase === "connected" || phase === "restored") && gap) {
      notes.push({ key, at, type: "back", text: `${phase === "connected" ? "Reconnected" : "Restored"} after ${((at - gap.from) / 1000).toFixed(1)} s` });
      Object.assign(gap, { to: at, back: true });
      gap = null;
    } else if (phase === "ended" && gap) gap.to = at;
  }
  return { notes, gaps };
}

/** Where each bar goes, in px: bars of a lane that overlap share its width. */
export type Placed<T> = T & { top: number; height: number; column: number; columns: number };

const BAR_MIN = 20;
/** Bars may overlap by this much: the reports of when one ends and the next starts aren't exact. */
const SLACK = 8;

/** Places bars at `scale` px a second from `start`. */
export function placeBars(bars: readonly Bar[], start: number, scale: number): Placed<Bar>[] {
  const placed: Placed<Bar>[] = [];
  for (const lane of ["omnio", "user"] as const) {
    let group: Placed<Bar>[] = [];
    let groupEnd = -1;
    let ends: number[] = [];
    const close = () => {
      for (const bar of group) bar.columns = ends.length;
      group = [];
      ends = [];
    };
    for (const bar of bars.filter((b) => b.lane === lane).sort((a, b) => a.from - b.from)) {
      const top = ((bar.from - start) / 1000) * scale;
      const height = Math.max(BAR_MIN, ((bar.to - bar.from) / 1000) * scale);
      if (top >= groupEnd - SLACK) close();
      let column = ends.findIndex((end) => end - SLACK <= top);
      if (column < 0) column = ends.length;
      ends[column] = top + height;
      groupEnd = Math.max(groupEnd, top + height);
      const at: Placed<Bar> = { ...bar, top, height, column, columns: 1 };
      group.push(at);
      placed.push(at);
    }
    close();
  }
  return placed;
}

export const MARK_HEIGHT = 18;

/** Places marks: `y` is their time, `top` their label's, moved down where the one before is in the way. */
export function placeMarks(marks: readonly Mark[], start: number, scale: number): (Mark & { y: number; top: number })[] {
  const next = { omnio: 0, user: 0 };
  return marks.map((mark) => {
    const y = ((mark.at - start) / 1000) * scale;
    const top = Math.max(y, next[mark.lane]);
    next[mark.lane] = top + MARK_HEIGHT;
    return { ...mark, y, top };
  });
}

/** Places notes as `placeMarks` does. The return of the connection goes above its time, over the gap it ends, clear of the marks there. */
export function placeNotes(notes: readonly Note[], start: number, scale: number): (Note & { y: number; top: number })[] {
  let next = 0;
  return notes.map((note) => {
    const y = ((note.at - start) / 1000) * scale;
    const top = Math.max(note.type === "back" ? y - MARK_HEIGHT - 10 : y, next);
    next = top + MARK_HEIGHT;
    return { ...note, y, top };
  });
}
