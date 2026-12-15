// The DebugPanel's Audio tab: the user's and Omnio's waveforms on the conversation's
// timeline, from the recorder of the exports, with the conversation's messages marked on
// them. A click on a mark opens its message on the Raw messages tab. The wheel scrolls
// along the conversation (with Ctrl or ⌘ it zooms), and the waveforms can be dragged.
// While no conversation runs, a click sets a playhead, and ▶ (or Space) replays the
// recording from there, with either side muted by its key.
// The tab draws only while it is open, at most a few times a second, and only its window.
import type { ConversationLogEntry } from "@soniox/client";
import { Play, Square, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { DebugRow } from "./debug-feed.ts";
import type { Peaks, Recorder } from "./recording.ts";

/** The widths of the window, in seconds. */
const WINDOWS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300];
/** The shortest time between two drawings, in milliseconds; shorter during a replay, for a smooth playhead. */
const FRAME_MS = 200;
const FRAME_MS_PLAYING = 33;
const LANE_H = 70;
const AXIS_H = 18;
const LABEL_H = 13;
const LABEL_ROWS = 3;
/** How near a mark the pointer must be to hover or open it, in pixels. */
const HIT_PX = 5;

type MarkKind = "interruption" | "user" | "agent" | "cancelled" | "tool" | "event" | "status" | "error";
/** A moment of the conversation; `seq` is its message in the log, which a click opens. */
type Mark = { at: number; kind: MarkKind; label: string; title: string; seq?: number };
/** Where a drawn mark's line went, and its label's box if it got one. */
type Placed = { x: number; mark: Mark; label?: { x: number; y: number; w: number } };

const short = (text: unknown) => String(text ?? "").replace(/\s+/g, " ").trim();

/** The messages worth marking on the waveforms. The many frequent ones (audio, text, positions, hearing, state) are left out. */
function marksOf(log: readonly ConversationLogEntry[], rows: readonly DebugRow[]): Mark[] {
  const marks: Mark[] = [];
  for (const entry of log) {
    const m = entry.message as Record<string, unknown> & { type: string };
    const at = entry.at;
    const seq = entry.seq;
    const add = (kind: MarkKind, label: string) => marks.push({ at, kind, label, title: `${entry.dir === "out" ? "→" : "←"} ${m.type}: ${label}`, seq });
    if (entry.dir === "in") {
      switch (m.type) {
        case "interaction_ready":
          add("status", "ready");
          break;
        case "interaction_ended":
          add("status", `ended: ${short(m.reason)}`);
          break;
        case "agent_output_start":
          add("agent", `output ${m.output_index}`);
          break;
        case "agent_output_cancel":
          add(m.cause === "user" ? "interruption" : "cancelled", `cancel ${m.output_index} · ${short(m.cause)}`);
          break;
        case "user_input":
          add("user", `user: ${short(m.text)}`);
          break;
        case "tool_start":
          add("tool", short(m.name));
          break;
        case "error":
          add("error", `error: ${short(m.error_type)}`);
          break;
        default:
          if (m.type.endsWith("_rejected")) add("error", m.type);
      }
    } else {
      switch (m.type) {
        case "user_text":
          add("user", `typed: ${short(m.text)}`);
          break;
        case "event":
          add("event", `event: ${short(m.content)}`);
          break;
        case "stop_agent_output":
          add("cancelled", "stop_agent_output");
          break;
        case "stop":
          add("status", "stop");
          break;
      }
    }
  }
  // The panel's own lines that no message of the log tells of: "Connecting", the SDK's errors.
  for (const row of rows) {
    if ((row.kind === "status" || row.kind === "error") && !row.message) {
      marks.push({ at: row.at, kind: row.kind === "error" ? "error" : "status", label: row.text, title: row.text });
    }
  }
  return marks.sort((a, b) => a.at - b.at);
}

/** A time of the conversation, with as many decimals as the axis step needs. */
function timeLabel(seconds: number, step: number): string {
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(decimals).padStart(decimals ? 3 + decimals : 2, "0")}`;
}

type View = {
  log: readonly ConversationLogEntry[];
  rows: readonly DebugRow[];
  start: number;
  span: number;
  /** Where the window ends (Date.now() ms), or null to follow the live end. */
  end: number | null;
  /** Where a replay starts (Date.now() ms), or null. */
  cursor: number | null;
  /** Where the replay is now (Date.now() ms), or null when none plays. */
  playhead: () => number | null;
  muted: { user: boolean; agent: boolean };
};

/** A replay that plays: its audio graph, and where in the recording its first sample was. */
type Replay = { ctx: AudioContext; source: AudioBufferSourceNode; gains: { user: GainNode; agent: GainNode }; startedAt: number; from: number };

export function AudioView({
  recorder,
  log,
  rows,
  start,
  live,
  onOpen,
}: {
  recorder: Recorder;
  log: readonly ConversationLogEntry[];
  rows: readonly DebugRow[];
  start: number;
  /** Whether a conversation runs: no replay then, to keep the replay out of the microphone. */
  live: boolean;
  onOpen: (seq: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(7);
  const [end, setEnd] = useState<number | null>(null);
  const span = WINDOWS[zoom]! * 1000;
  const [cursor, setCursor] = useState<number | null>(null);
  const [muted, setMuted] = useState({ user: false, agent: false });
  const replay = useRef<Replay | null>(null);
  const [playing, setPlaying] = useState(false);
  const playhead = () => {
    const r = replay.current;
    return r ? r.from + (r.ctx.currentTime - r.startedAt) * 1000 : null;
  };
  const view = useRef<View>({ log, rows, start, span, end, cursor, playhead, muted });
  view.current = { log, rows, start, span, end, cursor, playhead, muted };
  // What the last drawing showed: the window, and where each mark went.
  const drawn = useRef<{ from: number; to: number; live: number; placed: Placed[] }>({ from: 0, to: 0, live: 0, placed: [] });
  const [, redraw] = useState(0);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    let last = 0;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const at = view.current.playhead();
      if (now - last < (at === null ? FRAME_MS : FRAME_MS_PLAYING)) return;
      last = now;
      // A replay that leaves the window takes the window along.
      if (at !== null && (at > drawn.current.to || at < drawn.current.from)) moveRef.current(at + view.current.span * 0.9);
      drawn.current = paint(el, recorder, view.current);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [recorder]);

  /** Stops the replay, and leaves the playhead where it stopped, to go on from there. */
  const stop = () => {
    const r = replay.current;
    if (!r) return;
    const at = playhead();
    replay.current = null;
    r.source.onended = null;
    try {
      r.source.stop();
    } catch {
      // already ended
    }
    void r.ctx.close().catch(() => {});
    if (at !== null) setCursor(at);
    setPlaying(false);
  };
  /** Replays the recording from the playhead, or from the window's start. */
  const play = () => {
    if (live) return;
    stop();
    const data = recorder.replay();
    if (!data) return;
    const ctx = new AudioContext();
    const length = Math.max(1, data.channels[0].length, data.channels[1].length);
    const buffer = ctx.createBuffer(2, length, data.rate);
    buffer.copyToChannel(data.channels[0] as Float32Array<ArrayBuffer>, 0);
    buffer.copyToChannel(data.channels[1] as Float32Array<ArrayBuffer>, 1);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    // Each side to both ears, a little down so that the two together do not clip.
    const split = ctx.createChannelSplitter(2);
    const gains = { user: ctx.createGain(), agent: ctx.createGain() };
    gains.user.gain.value = muted.user ? 0 : 0.8;
    gains.agent.gain.value = muted.agent ? 0 : 0.8;
    source.connect(split);
    split.connect(gains.user, 0);
    split.connect(gains.agent, 1);
    gains.user.connect(ctx.destination);
    gains.agent.connect(ctx.destination);
    const from = Math.max(data.zero, Math.min(cursor ?? drawn.current.from, data.zero + (length / data.rate) * 1000));
    source.start(0, (from - data.zero) / 1000);
    source.onended = () => {
      replay.current = null;
      void ctx.close().catch(() => {});
      setCursor(null);
      setPlaying(false);
    };
    replay.current = { ctx, source, gains, startedAt: ctx.currentTime, from };
    setPlaying(true);
  };
  const toggleSide = (side: "user" | "agent") => {
    const next = { ...muted, [side]: !muted[side] };
    setMuted(next);
    const r = replay.current;
    if (r) r.gains[side].gain.value = next[side] ? 0 : 0.8;
  };
  // No replay while a conversation runs, and none after the tab closes.
  useEffect(() => {
    if (live) stop();
  }, [live]);
  const playRef = useRef(play);
  playRef.current = play;
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => () => stopRef.current(), []);

  /** Moves the window so that it ends at `to`, or follows the live end once it reaches it. */
  const moveTo = (to: number) => setEnd(to >= drawn.current.live ? null : to);
  /** Zooms to window `next`, keeping the time under `x` (pixels from the left) in place. */
  const zoomTo = (next: number, x?: number) => {
    const clamped = Math.max(0, Math.min(WINDOWS.length - 1, next));
    if (clamped === zoom) return;
    const { from, to } = drawn.current;
    const width = canvas.current?.clientWidth || 1;
    const share = x === undefined ? (end === null ? 1 : 0.5) : x / width;
    const at = from + (to - from) * share;
    const nextSpan = WINDOWS[clamped]! * 1000;
    setZoom(clamped);
    if (end !== null || x !== undefined) moveTo(at + nextSpan * (1 - share));
  };

  // The wheel scrolls along the conversation, or zooms with Ctrl or ⌘; a listener of its own, to keep the panel from scrolling.
  const zoomRef = useRef(zoomTo);
  zoomRef.current = zoomTo;
  const moveRef = useRef(moveTo);
  moveRef.current = moveTo;
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const step = event.deltaY > 0 ? 1 : -1;
        zoomRef.current(WINDOWS.indexOf(view.current.span / 1000) + step, event.offsetX);
        return;
      }
      const { from, to } = drawn.current;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      moveRef.current(to + (delta * (to - from)) / (el.clientWidth || 1));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Dragging pans; a press that does not move opens the mark under it.
  const press = useRef<{ x: number; to: number; moved: boolean } | null>(null);
  /** The mark whose label is under the pointer, or else whose line is nearest it. */
  const markAt = (x: number, y: number) => {
    const onLabel = drawn.current.placed.find((p) => p.label && x >= p.label.x && x <= p.label.x + p.label.w && y >= p.label.y && y <= p.label.y + LABEL_H);
    if (onLabel) return onLabel.mark;
    let best: Placed | null = null;
    for (const p of drawn.current.placed) if (Math.abs(p.x - x) <= HIT_PX && (!best || Math.abs(p.x - x) < Math.abs(best.x - x))) best = p;
    return best?.mark ?? null;
  };

  return (
    <div className="sx-debug-audio">
      <div className="sx-debug-audio-tools">
        <button
          type="button"
          className="sx-debug-audio-key is-user"
          aria-pressed={!muted.user}
          title={muted.user ? "The user is muted in the replay. Click to hear them." : "Click to mute the user in the replay."}
          onClick={() => toggleSide("user")}
        >
          User
        </button>
        <button
          type="button"
          className="sx-debug-audio-key is-agent"
          aria-pressed={!muted.agent}
          title={muted.agent ? "Omnio is muted in the replay. Click to hear Omnio." : "Click to mute Omnio in the replay."}
          onClick={() => toggleSide("agent")}
        >
          Omnio
        </button>
        <button
          type="button"
          className="sx-debug-icon"
          disabled={live}
          aria-label={playing ? "Stop the replay" : "Replay from the playhead"}
          title={live ? "Replay is available when no conversation runs." : playing ? "Stop (Space)" : "Replay from the playhead, or from the window's start (Space)"}
          onClick={() => (playing ? stop() : play())}
        >
          {playing ? <Square aria-hidden /> : <Play aria-hidden />}
        </button>
        <span className="sx-debug-audio-window">{WINDOWS[zoom]! < 1 ? `${WINDOWS[zoom]! * 1000} ms` : `${WINDOWS[zoom]} s`}</span>
        <button type="button" className="sx-debug-icon" title="Zoom out (Ctrl or ⌘ and the wheel)" aria-label="Zoom out" disabled={zoom === WINDOWS.length - 1} onClick={() => zoomTo(zoom + 1)}>
          <ZoomOut aria-hidden />
        </button>
        <button type="button" className="sx-debug-icon" title="Zoom in (Ctrl or ⌘ and the wheel)" aria-label="Zoom in" disabled={zoom === 0} onClick={() => zoomTo(zoom - 1)}>
          <ZoomIn aria-hidden />
        </button>
      </div>
      <canvas
        ref={canvas}
        className="sx-debug-audio-canvas"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key !== " ") return;
          event.preventDefault();
          if (playing) stop();
          else play();
        }}
        aria-label="Waveforms of the user and of Omnio, with the conversation's messages marked. The wheel scrolls, Ctrl or ⌘ and the wheel zooms, and a click on a mark opens its message."
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          press.current = { x: event.nativeEvent.offsetX, to: drawn.current.to, moved: false };
        }}
        onPointerMove={(event) => {
          const x = event.nativeEvent.offsetX;
          const p = press.current;
          if (p) {
            if (Math.abs(x - p.x) > 3) p.moved = true;
            if (p.moved) {
              const { from, to } = drawn.current;
              moveTo(p.to - ((x - p.x) * (to - from)) / (event.currentTarget.clientWidth || 1));
            }
            return;
          }
          const mark = markAt(x, event.nativeEvent.offsetY);
          event.currentTarget.title = mark ? `${mark.title}${mark.seq !== undefined ? "\nClick to open it in Raw messages." : ""}` : "";
          event.currentTarget.style.cursor = mark?.seq !== undefined ? "pointer" : "grab";
        }}
        onPointerUp={(event) => {
          const p = press.current;
          press.current = null;
          if (p && !p.moved) {
            const x = event.nativeEvent.offsetX;
            const mark = markAt(x, event.nativeEvent.offsetY);
            if (mark?.seq !== undefined) onOpen(mark.seq);
            else if (!live) {
              // A playhead where the click fell; a replay that plays goes on from there.
              const { from, to } = drawn.current;
              const at = from + ((to - from) * x) / (event.currentTarget.clientWidth || 1);
              if (playing) {
                stop();
                setCursor(at);
                setTimeout(() => playRef.current(), 0);
              } else setCursor(at);
            }
          }
          redraw((n) => n + 1);
        }}
      />
      <div className="sx-debug-audio-scrub">
        <button type="button" className="sx-debug-audio-live" aria-pressed={end === null} onClick={() => setEnd(null)}>
          Live
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          value={end === null ? 1 : Math.max(0, Math.min(1, (end - (start || end)) / Math.max(1, drawn.current.live - (start || end))))}
          onChange={(e) => {
            const share = Number(e.target.value);
            const first = start || Date.now();
            moveTo(first + Math.max(span, (drawn.current.live - first) * share));
          }}
          aria-label="Where the window ends"
        />
      </div>
    </div>
  );
}

/** Draws one frame. Returns the window it showed and where each mark went. */
function paint(el: HTMLCanvasElement, recorder: Recorder, { log, rows, start, span, end, cursor, playhead, muted }: View) {
  const dpr = window.devicePixelRatio || 1;
  const w = el.clientWidth;
  const h = LABEL_ROWS * LABEL_H + 2 * LANE_H + AXIS_H;
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
    el.style.height = `${h}px`;
  }
  const first = start || Date.now();
  // The live end: now, or where the audio stopped once it stops coming (the conversation ended).
  const recorded = recorder.endsAt();
  const live = Math.max(first + span, recorded !== null && Date.now() - recorded > 1000 ? recorded + 500 : Date.now());
  const to = Math.min(end ?? live, live);
  const from = to - span;
  const g = el.getContext("2d");
  if (!g || w === 0) return { from, to, live, placed: [] };
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const css = getComputedStyle(el);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const X = (t: number) => ((t - from) / span) * w;
  const top = LABEL_ROWS * LABEL_H;

  const { user, agent } = recorder.waveform(from, to, Math.max(1, Math.round(w)));
  const lane = (peaks: Peaks, y: number, fill: string) => {
    let peak = 0.05;
    for (let i = 0; i < peaks.max.length; i++) {
      const hi = peaks.max[i]!;
      const lo = peaks.min[i]!;
      if (hi === hi) peak = Math.max(peak, hi, -lo); // NaN marks no audio in a line
    }
    const mid = y + LANE_H / 2;
    const amp = LANE_H / 2 - 3;
    g.fillStyle = color("--wave-line");
    g.fillRect(0, mid, w, 1);
    if (peaks.line) {
      // Fewer samples than pixels: a line through the waveform's values.
      g.strokeStyle = fill;
      g.lineWidth = 1.25;
      g.beginPath();
      let open = false;
      for (let i = 0; i < peaks.max.length; i++) {
        const v = peaks.max[i]!;
        if (v !== v) {
          open = false;
          continue;
        }
        const py = mid - (v / peak) * amp;
        if (open) g.lineTo(i + 0.5, py);
        else g.moveTo(i + 0.5, py);
        open = true;
      }
      g.stroke();
      return;
    }
    g.fillStyle = fill;
    for (let i = 0; i < peaks.max.length; i++) {
      if (peaks.max[i] === 0 && peaks.min[i] === 0) continue;
      const y0 = mid - (peaks.max[i]! / peak) * amp;
      const y1 = mid - (peaks.min[i]! / peak) * amp;
      // Audio too quiet to show as more than a line (room noise) is drawn faint.
      g.globalAlpha = y1 - y0 < 1.5 ? 0.3 : 1;
      g.fillRect(i, y0, 1, Math.max(1, y1 - y0));
    }
    g.globalAlpha = 1;
  };
  // A side muted in the replay is drawn dim.
  g.globalAlpha = muted.user ? 0.35 : 1;
  lane(user, top, color("--wave-user"));
  g.globalAlpha = muted.agent ? 0.35 : 1;
  lane(agent, top + LANE_H, color("--wave-agent"));
  g.globalAlpha = 1;

  // Time of the conversation, at a step that keeps the labels apart.
  const steps = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];
  const step = steps.find((s) => (s * 1000 * w) / span >= 64) ?? 300;
  g.font = `11px ${css.fontFamily}`;
  g.textBaseline = "bottom";
  g.fillStyle = color("--wave-muted");
  for (let k = Math.max(0, Math.ceil((from - first) / 1000 / step)); first + k * step * 1000 <= to; k++) {
    const x = X(first + k * step * 1000);
    g.fillRect(x, top + 2 * LANE_H, 1, 4);
    g.fillText(timeLabel(k * step, step), x + 3, h);
  }

  // The marks: a line through both lanes, the label in the first free row above them.
  const placed: Placed[] = [];
  const rowEnds = new Array<number>(LABEL_ROWS).fill(-Infinity);
  g.textBaseline = "top";
  for (const mark of marksOf(log, rows)) {
    if (mark.at < from || mark.at > to) continue;
    const x = X(mark.at);
    g.fillStyle = color(`--mark-${mark.kind}`) || color("--wave-muted");
    g.globalAlpha = mark.kind === "interruption" || mark.kind === "error" ? 1 : 0.7;
    g.fillRect(Math.round(x), top, mark.kind === "interruption" ? 2 : 1, 2 * LANE_H);
    g.globalAlpha = 1;
    const label = mark.label.length > 28 ? `${mark.label.slice(0, 27)}…` : mark.label;
    const tw = g.measureText(label).width;
    const row = rowEnds.findIndex((endX) => endX < x);
    if (row >= 0) {
      if (mark.seq !== undefined) {
        g.fillRect(x + 2, row * LABEL_H + 11, tw, 1); // underlined: a link
      }
      g.fillText(label, x + 2, row * LABEL_H);
      rowEnds[row] = x + tw + 8;
      placed.push({ x, mark, label: { x: x + 2, y: row * LABEL_H, w: tw } });
    } else {
      placed.push({ x, mark });
    }
  }
  // The playhead of the replay, or where the next one starts.
  const at = playhead() ?? cursor;
  if (at !== null && at >= from && at <= to) {
    g.fillStyle = color("--wave-playhead");
    g.fillRect(Math.round(X(at)) - 1, top, 2, 2 * LANE_H + 4);
  }
  return { from, to, live, placed };
}
