import { MessageSquareText, Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import logoUrl from "./assets/insuriox-logo.svg";
import markUrl from "./assets/insuriox-mark.svg";

/** Where the call stands, as the bar shows it. */
export type CallStatus = "idle" | "connecting" | "reconnecting" | "live" | "ended" | "error";

/** How long the call has been live, as "m:ss". Kept by the page, so moving the pill doesn't restart it. */
export function useElapsed(running: boolean) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) {
      setStart(null);
      return;
    }
    setStart(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const s = start ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const LABEL: Record<CallStatus, string> = {
  idle: "Open 24/7",
  connecting: "Calling…",
  reconnecting: "Reconnecting…",
  live: "On the call",
  ended: "Call ended",
  error: "Couldn't connect",
};

/**
 * The call, as one pill: who you're talking to, how long, and its controls
 * (mute, text chat, hang up). It sits in the bar, and moves into the text
 * chat's header while the chat is open; there it has no chat button (the
 * chat's own close button sits beside it). With no call running, `callLabel`
 * puts the call button where the controls would be.
 */
export function CallPill({
  status,
  muted,
  speaking,
  elapsed,
  onMute,
  onChat,
  onHangUp,
  callLabel,
  onCall,
}: {
  status: CallStatus;
  muted: boolean;
  speaking: boolean;
  elapsed: string;
  onMute: () => void;
  /** Opens the text chat; leave out inside the chat. */
  onChat?: () => void;
  onHangUp: () => void;
  /** No call running: the button that starts or continues one, in place of the controls. */
  callLabel?: string;
  onCall?: () => void;
}) {
  const live = status === "live";
  return (
    <div className={`bar-call is-${status}${speaking && live ? " is-speaking" : ""}`}>
      <span className="bar-avatar" aria-hidden>
        <img src={markUrl} alt="" />
      </span>
      <span className="bar-who" role="status">
        <strong>Insuriox claims</strong>
        <span>
          {live && muted ? "Your mic is muted" : LABEL[status]}
          {live && <span className="bar-time"> · {elapsed}</span>}
        </span>
      </span>
      {callLabel ? (
        <button type="button" className="bar-dial" onClick={onCall}>
          <Phone aria-hidden /> {callLabel}
        </button>
      ) : (
        <span className="bar-controls">
          <button
            type="button"
            className={muted ? "bar-control is-on" : "bar-control"}
            aria-pressed={muted}
            aria-label={muted ? "Unmute" : "Mute"}
            title={muted ? "Unmute" : "Mute"}
            disabled={!live}
            onClick={onMute}
          >
            {muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
          </button>
          {onChat && (
            <button type="button" className="bar-control" aria-label="Text chat" title="Text chat" onClick={onChat}>
              <MessageSquareText aria-hidden />
            </button>
          )}
          <button type="button" className="bar-control is-end" aria-label="Hang up" title="Hang up" onClick={onHangUp}>
            <PhoneOff aria-hidden />
          </button>
        </span>
      )}
    </div>
  );
}

/**
 * The top of the screen: Insuriox on the left, the call's pill in the middle:
 * the call with its controls, or with no call the button to start one (where
 * the screen has none of its own). Empty while the text chat has the pill, and
 * on screens with their own call button.
 */
export function CallBar({ pill }: { pill: ReactNode }) {
  return (
    <header className="bar">
      <img className="bar-brand" src={logoUrl} alt="Insuriox" />
      {pill ?? <span aria-hidden />}
      <span aria-hidden />
    </header>
  );
}
