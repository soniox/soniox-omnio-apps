// The guide's panel in the glasses' HUD, top right, in the HUD's
// blue wireframe look: a ring (how the guide is: connecting, listening, hearing,
// speaking), its status, what it last said, what it hears now (dim grey), and
// the microphone. The guide is always on
// (web/index.tsx starts it), and voice only: nothing to type in, no hang-up.
// After an error a click on the orb connects again. Key: T mutes the microphone.
import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef } from "react";
import type { UseConversationReturn } from "@soniox/react";
import "./voice.css";
import { level, MAX_ANNOYANCE } from "./annoyance.ts";
import type { InteractionGrant } from "../../../../shared/protocol.ts";

/** Delivery tags in Omnio's text, such as "[warm]", are for the voice, not the screen. */
const spoken = (text: string) => text.replace(/\[[a-z][a-z _-]*\]\s*/gi, "").trim();

/** The end of a long text, so the newest words stay in two lines. */
export const tail = (text: string, max = 150) => (text.length <= max ? text : `…${text.slice(text.length - max + 1).replace(/^\S*\s/, "")}`);

export type DockProps = {
  omnio: UseConversationReturn<InteractionGrant>;
  onMute: () => void;
  onReconnect: () => void;
  /** How fed up the guide is, 0-10 (voice/annoyance.ts). */
  annoyance: number;
};

type Mood = "off" | "connecting" | "listening" | "hearing" | "speaking" | "muted" | "error";

export function Dock({ omnio, onMute, onReconnect, annoyance }: DockProps) {
  const live = omnio.isLive;

  // Read the latest props from the key handler, which is registered once.
  const latest = useRef({ live, onMute });
  latest.current = { live, onMute };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.code === "KeyT" && latest.current.live) {
        e.preventDefault();
        latest.current.onMute();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const lastAgent = omnio.transcript.findLast((item) => item.type === "agent_output" && spoken(item.text));
  const hearing = `${omnio.hearing.final}${omnio.hearing.nonfinal}`.trim();
  const said = lastAgent?.type === "agent_output" ? tail(spoken(lastAgent.text), 320) : "";

  // the SDK's phase: `failed` (ended with an error) and `dropped` (the connection lost) are both offline
  const phase = omnio.phase;
  const offline = Boolean(omnio.error) || phase === "failed" || phase === "dropped";
  const mood: Mood = offline
    ? "error"
    : phase === "connecting" || phase === "resuming"
      ? "connecting"
      : !live
        ? "off"
        : omnio.microphoneMuted && !omnio.isAgentSpeaking
          ? "muted"
          : omnio.isAgentSpeaking
            ? "speaking"
            : hearing
              ? "hearing"
              : "listening";

  const status: Record<Mood, string> = {
    off: "connecting",
    connecting: "connecting",
    listening: "listening",
    hearing: "hearing you",
    speaking: "speaking",
    muted: "mic off",
    error: phase === "dropped" ? "connection lost" : "offline",
  };
  const heard = hearing && !omnio.microphoneMuted ? tail(hearing, 90) : "";

  return (
    <section className={`hud-card sg-guide is-${mood}`} aria-label="Guide in the glasses">
      <div className="sg-guide-head">
        <button type="button" className="sg-orb" onClick={offline || !omnio.isActive ? onReconnect : undefined} aria-label={offline ? "Reconnect the guide" : "The guide"} tabIndex={offline ? 0 : -1}>
          <span className="sg-orb-ring" />
          <span className="sg-orb-core" />
        </button>
        <span className="sg-guide-title">Guide</span>
        <span className="sg-guide-status" role="status">
          · {status[mood]}
        </span>
        <button
          type="button"
          className="sg-guide-mic"
          disabled={!live}
          aria-pressed={omnio.microphoneMuted}
          aria-label={omnio.microphoneMuted ? "Turn the microphone on (T)" : "Turn the microphone off (T)"}
          title={omnio.microphoneMuted ? "Turn the microphone on (T)" : "Turn the microphone off (T)"}
          onClick={onMute}
        >
          {omnio.microphoneMuted ? <MicOff /> : <Mic />}
          <kbd>T</kbd>
        </button>
      </div>
      {offline ? (
        <p className="sg-guide-said is-error" role="alert">
          {omnio.error?.message ?? "The guide lost its connection."} Click the ring to reconnect.
        </p>
      ) : (
        <p className="sg-guide-said" aria-live="polite">
          {said || "…"}
        </p>
      )}
      {heard && <p className="sg-guide-heard">You: {heard}</p>}
      <AnnoyanceMeter score={annoyance} />
    </section>
  );
}

/** Ten bars, filled up to the score: blue while calm, amber when annoyed, red when fuming. */
function AnnoyanceMeter({ score }: { score: number }) {
  const { name } = level(score);
  const tone = score >= 8 ? "is-hot" : score >= 4 ? "is-warm" : "";
  return (
    <div className={`sg-annoy ${tone}`} role="meter" aria-label="Guide's annoyance" aria-valuemin={0} aria-valuemax={MAX_ANNOYANCE} aria-valuenow={score} aria-valuetext={`${score} of ${MAX_ANNOYANCE}, ${name}`}>
      <span className="sg-annoy-label">Annoyance</span>
      <span className="sg-annoy-bars">
        {Array.from({ length: MAX_ANNOYANCE }, (_, i) => (
          <i key={i} className={score >= i + 1 ? "on" : score > i ? "half" : ""} />
        ))}
      </span>
      <span className="sg-annoy-name">{name}</span>
    </div>
  );
}
