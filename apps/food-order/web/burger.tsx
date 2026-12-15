import type { BrowserConversation, ConversationLogEntry } from "@soniox/client";
import { useEffect, useRef } from "react";
import { VoiceMeter } from "./voice-meter.ts";
import bottomUrl from "./burger-bottom.svg";
import topUrl from "./burger-top.svg";

// The halves, from their viewBoxes: both are level, and their bounds hug the strokes.
const TOP = { w: 106.303, h: 60.5042 };
const BOTTOM = { w: 102.895, h: 33.1641 };

type Pose = { deg: number; x: number; y: number };
// Where each half sits in the still logo (mcsoniox-wordmark.svg's source, viewBox 568 × 134): a
// rotation about the half's top-left corner, then that corner's place, in logo units.
const TOP_POSE: Pose = { deg: -28.3307, x: -2.9541, y: 47.9231 };
const BOTTOM_POSE: Pose = { deg: -15, x: 23.4675, y: 97.2499 };
/** The burger at rest, strokes included, in logo units: the box `Burger` fills. */
export const BURGER_BOX = { x: 9.4731, y: 9.4803, w: 116.1014, h: 114.4007 };
/** The jaw's hinge, in the top half's own units: inside the back end of the ketchup, where the halves meet. */
const HINGE = { x: 6, y: 57 };
/** At the loudest, the mouth opens this far, in degrees. Quiet, it's shut. */
const OPEN_MAX = 40;

// While a session is live: the halves level, the top resting shut on the bottom, centred in the box.
const SHUT_GAP = 0.5;
const STACK_H = TOP.h + SHUT_GAP + BOTTOM.h;
const LEVEL_TOP: Pose = { deg: 0, x: BURGER_BOX.x + (BURGER_BOX.w - TOP.w) / 2, y: BURGER_BOX.y + (BURGER_BOX.h - STACK_H) / 2 };
const LEVEL_BOTTOM: Pose = { deg: 0, x: BURGER_BOX.x + (BURGER_BOX.w - BOTTOM.w) / 2, y: LEVEL_TOP.y + TOP.h + SHUT_GAP };

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** Where a half's box goes, in logo units, so that turning it about `pivot` (its own units) gives `pose`. */
function corner(pose: Pose, pivot: { x: number; y: number }) {
  const a = (pose.deg * Math.PI) / 180;
  // Turning about the pivot instead of the corner moves the half: shift it back by the difference.
  return {
    x: pose.x + Math.cos(a) * pivot.x - Math.sin(a) * pivot.y - pivot.x,
    y: pose.y + Math.sin(a) * pivot.x + Math.cos(a) * pivot.y - pivot.y,
  };
}

/** A half's place in the box at its logo pose, turning about `pivot` so the jaw can turn there. */
function place(half: { w: number; h: number }, pose: Pose, pivot = { x: 0, y: 0 }) {
  const { x, y } = corner(pose, pivot);
  return {
    left: pct(x - BURGER_BOX.x, BURGER_BOX.w),
    top: pct(y - BURGER_BOX.y, BURGER_BOX.h),
    width: pct(half.w, BURGER_BOX.w),
    height: pct(half.h, BURGER_BOX.h),
    transformOrigin: `${pct(pivot.x, half.w)} ${pct(pivot.y, half.h)}`,
    transform: `rotate(${pose.deg}deg)`,
  };
}
const TOP_AT = place(TOP, TOP_POSE, HINGE);
const BOTTOM_AT = place(BOTTOM, BOTTOM_POSE);

/** How far each half moves from its logo pose to the level one, in logo units. */
const shift = (logo: Pose, level: Pose, pivot = { x: 0, y: 0 }) => {
  const a = corner(logo, pivot);
  const b = corner(level, pivot);
  return { x: b.x - a.x, y: b.y - a.y, deg: level.deg - logo.deg };
};
const TOP_SHIFT = shift(TOP_POSE, LEVEL_TOP, HINGE);
const BOTTOM_SHIFT = shift(BOTTOM_POSE, LEVEL_BOTTOM);
/** "!" in Sunny's text: a jump with a backflip. */
const FLIP_MS = 620;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);

/**
 * The logo's burger, alive. With no live session the halves sit exactly as in the still logo. Once
 * a session is live they settle level, the mouth shut; while Sunny talks the top half is her jaw:
 * it opens with her voice (frequency analysis of what's playing) and shuts in the pauses, and the
 * burger bounces, sways and hops on syllables. A "!" in her text, as it arrives on the WebSocket,
 * makes it jump and backflip. When the session ends it goes back to the logo's pose. It fills its
 * parent, which the logo places at `BURGER_BOX`; `size` is that box's width in pixels, to scale
 * the motion. Every frame writes transforms straight to the elements: nothing re-renders.
 */
export function Burger({ conversation, live, size }: { conversation: BrowserConversation | null; live: boolean; size: number }) {
  const hop = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  const jaw = useRef<HTMLImageElement>(null);
  const base = useRef<HTMLImageElement>(null);
  const liveRef = useRef(live);
  liveRef.current = live;

  useEffect(() => {
    if (!conversation) return; // nothing to say: the still logo
    // Low (voice pitch), mid (vowel formants) and high (sibilants).
    const meter = new VoiceMeter([
      [80, 400],
      [400, 2500],
      [2500, 8000],
    ]);
    const s = { live: 0, level: 0, slow: 0, talk: 0, jaw: 0, y: 0, vy: 0, squash: 0, lastHop: 0, sway: 0, flipAt: -Infinity, flipQueued: false };
    const unit = size / BURGER_BOX.w; // pixels per logo unit
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const excite = () => {
      if (still || !liveRef.current) return;
      if (performance.now() - s.flipAt < FLIP_MS) s.flipQueued = true;
      else s.flipAt = performance.now();
    };
    const onMessage = ({ dir, message }: ConversationLogEntry) => {
      if (dir === "in" && message.type === "agent_output_text" && message.text.includes("!")) excite();
    };
    const stopListening = meter.listen(conversation);
    conversation.on("message", onMessage);

    /** A half's transform: `amount` of the way from its logo pose to level, turned `extra` more. */
    const posed = (pose: Pose, to: { x: number; y: number; deg: number }, amount: number, extra: number) =>
      `translate(${to.x * amount * unit}px, ${to.y * amount * unit}px) rotate(${pose.deg + to.deg * amount + extra}deg)`;

    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const r = meter.read(now);
      const v = { level: r.level, low: r.bands[0], mid: r.bands[1] };

      // From the logo's pose to level and shut as the session goes live, and back when it ends.
      s.live += ((liveRef.current ? 1 : 0) - s.live) * Math.min(1, dt * 6);
      const level = s.live * s.live * (3 - 2 * s.live);

      // Envelopes: quick to rise, slower to fall, so the mouth snaps open and settles shut.
      s.level += (v.level - s.level) * (v.level > s.level ? 0.6 : 0.2);
      s.slow += (v.level - s.slow) * 0.06;
      s.talk += ((v.level > 0.08 ? 1 : 0) - s.talk) * Math.min(1, dt * 3);
      // Square root: ordinary syllables open it well, not only the loudest vowels.
      const open = clamp(Math.sqrt(clamp((0.35 * v.low + 0.65 * v.mid) * 1.3 - 0.06)));
      s.jaw += (open - s.jaw) * (open > s.jaw ? 0.55 : 0.3);

      // A hop on each syllable: the loudness jumps above its own running average.
      if (!still && s.level - s.slow > 0.2 && now - s.lastHop > 200 && s.y >= -0.5) {
        s.vy = -(0.5 + 0.7 * s.level) * size * 3.6;
        s.lastHop = now;
      }
      s.vy += size * 45 * dt;
      s.y += s.vy * dt;
      if (s.y > 0) {
        if (s.vy > size) s.squash = Math.min(0.2, s.vy / (size * 30));
        s.y = 0;
        s.vy = 0;
      }
      s.squash *= 0.82;
      s.sway += dt * 2 * Math.PI * 1.4 * s.talk;

      // "!": up and over backwards, mouth open.
      let flip = 0;
      let jump = 0;
      let cheer = 0;
      const p = (now - s.flipAt) / FLIP_MS;
      if (p >= 0 && p < 1) {
        flip = -360 * easeInOut(p);
        jump = -4 * p * (1 - p) * size * 0.6;
        cheer = Math.sin(p * Math.PI);
      } else if (p >= 1 && s.flipQueued) {
        s.flipQueued = false;
        s.flipAt = now;
      }

      const talk = still ? 0 : s.talk;
      const x = Math.sin(s.sway) * size * 0.09 * talk;
      const tilt = Math.sin(s.sway + 0.7) * 7 * talk;
      const sy = 1 + 0.07 * v.low * talk - s.squash;
      const sx = 1 + s.squash * 0.8 - 0.03 * v.low * talk;
      // The mouth: shut, opening as far as her voice says (and wide for a cheer).
      const opening = Math.max(s.jaw * s.talk, 0.6 * cheer) * OPEN_MAX * level;
      hop.current!.style.transform = `translate(${x}px, ${s.y + jump}px) rotate(${flip}deg)`;
      body.current!.style.transform = `rotate(${tilt}deg) scale(${sx}, ${sy})`;
      jaw.current!.style.transform = posed(TOP_POSE, TOP_SHIFT, level, -opening);
      base.current!.style.transform = posed(BOTTOM_POSE, BOTTOM_SHIFT, level, 0);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      stopListening();
      conversation.off("message", onMessage);
      // Back to the still logo.
      hop.current?.style.removeProperty("transform");
      body.current?.style.removeProperty("transform");
      jaw.current?.style.setProperty("transform", TOP_AT.transform);
      base.current?.style.setProperty("transform", BOTTOM_AT.transform);
    };
  }, [conversation, size]);

  return (
    <span className="mc-burger" aria-hidden="true">
      <span className="mc-burger-hop" ref={hop}>
        <span className="mc-burger-body" ref={body}>
          <img ref={base} src={bottomUrl} alt="" style={BOTTOM_AT} />
          <img ref={jaw} src={topUrl} alt="" style={TOP_AT} />
        </span>
      </span>
    </span>
  );
}
