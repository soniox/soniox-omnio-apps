import {
  AlarmClock,
  Grid3x3,
  MessageCircle,
  Mic,
  MicOff,
  Phone as PhoneIcon,
  Plus,
  UserRound,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ConversationStatus } from "@soniox/client";
import { SUPPORT_LINE } from "../shared/types.ts";

export type Mode = "inbound" | "outbound";

/** localStorage: the text message whose banner was dismissed. */
const SMS_DISMISSED = "phone-support-sms-dismissed";

/** The time of day for the status bar, as the iPhone shows it: "9:41". */
function useClock() {
  const read = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M$/i, "");
  const [time, setTime] = useState(read);
  useEffect(() => {
    const t = setInterval(() => setTime(read()), 5000);

    return () => clearInterval(t);
  }, []);

  return time;
}

/** The status bar's signal bars and battery, drawn like the iPhone's. */
function SignalBars() {
  return (
    <svg className="ph-signal" viewBox="0 0 18 12" aria-hidden>
      <rect x="0" y="8" width="3" height="4" rx="1" />
      <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
      <rect x="10" y="3" width="3" height="9" rx="1" />
      <rect x="15" y="0" width="3" height="12" rx="1" />
    </svg>
  );
}

function Battery() {
  return (
    <svg className="ph-battery" viewBox="0 0 27 13" aria-hidden>
      <rect x="0.5" y="0.5" width="23" height="12" rx="3.8" fill="none" stroke="currentColor" opacity="0.4" />
      <rect x="2" y="2" width="16" height="9" rx="2.4" />
      <path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" opacity="0.4" />
    </svg>
  );
}

function useTimer(running: boolean) {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) {
      setStart(null);

      return;
    }
    setStart(Date.now());
    const t = setInterval(() => setNow(Date.now()), 500);

    return () => clearInterval(t);
  }, [running]);
  const s = start ? Math.max(0, Math.floor((now - start) / 1000)) : 0;

  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** A button with its label underneath, as on the iPhone call screen. */
function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="ph-labeled">
      {children}
      <span aria-hidden>{label}</span>
    </div>
  );
}

/**
 * One of the round, frosted call screen keys. Without `onClick` it is there for the look only:
 * dimmed and disabled (the line is voice only, there's no keypad or FaceTime).
 */
function Key({
  label,
  ariaLabel,
  active,
  small,
  onClick,
  children,
}: {
  label: string;
  ariaLabel?: string;
  active?: boolean;
  small?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const classes = ["ph-key", small && "ph-key-small", active && "is-on"].filter(Boolean).join(" ");

  return (
    <Labeled label={label}>
      <button
        type="button"
        className={classes}
        aria-label={ariaLabel ?? label}
        aria-pressed={onClick ? Boolean(active) : undefined}
        disabled={!onClick}
        onClick={onClick}
      >
        {children}
      </button>
    </Labeled>
  );
}

/**
 * The caller's phone, styled after the iPhone call screen, with the other
 * party's number in large type. Voice only: no captions, no chat (the Debug
 * panel has the transcript).
 *   Inbound, idle:  the support number and a green Call button.
 *   Outbound:       the call rings in; Accept (green) or Decline (red).
 *                   Afterwards, "Missed call" or "Call ended", and Call back.
 *   In a call:      the timer, the number, the keys (only mute works) and a red hang-up button.
 */
export function Phone({
  sms,
  mode,
  status,
  error,
  incoming,
  outcome,
  dialing,
  muted,
  onToggleMute,
  onDial,
  onHangUp,
  onAnswer,
  onDecline,
}: {
  /** A text message from SNX Broadband, shown as it arrives: a banner at the top of the screen. */
  sms: string | null;
  mode: Mode;
  /** The call's status, from `useConversation`. */
  status: ConversationStatus;
  /** Why the call failed, when it did. */
  error: string | null;
  incoming: boolean;
  outcome: "missed" | "ended" | null;
  /** This call is one we dialed (the support line), not one we answered. */
  dialing: boolean;
  /** The microphone is muted, from `useConversation`. */
  muted: boolean;
  onToggleMute: () => void;
  onDial: () => void;
  onHangUp: () => void;
  onAnswer: () => void;
  onDecline: () => void;
}) {
  // The text message's banner can be dismissed (remembered across reloads); the icon in the
  // status bar stays while there's a message, and brings the banner back.
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(SMS_DISMISSED));
  const dismiss = (on: boolean) => {
    if (on && sms) localStorage.setItem(SMS_DISMISSED, sms);
    else localStorage.removeItem(SMS_DISMISSED);
    setDismissed(on ? sms : null);
  };
  const showSms = sms !== null && dismissed !== sms;
  const connecting = status === "connecting" || status === "resuming";
  const inCall = connecting || status === "live" || status === "stopping";
  const timer = useTimer(status === "live" || status === "stopping");
  const clock = useClock();

  // Laid out like the iPhone call screen: a small status line, the number in large type,
  // and the buttons at the bottom, each with its label underneath.
  let sub: React.ReactNode;
  let controls: React.ReactNode = null;
  if (inCall) {
    sub = connecting ? (dialing ? "calling…" : "connecting…") : <span className="tabular">{timer}</span>;
    controls = (
      <>
        <div className="ph-grid">
          <Key label="mute" active={muted} onClick={onToggleMute} ariaLabel={muted ? "Unmute" : "Mute"}>
            {muted ? <MicOff aria-hidden /> : <Mic aria-hidden />}
          </Key>
          <Key label="keypad">
            <Grid3x3 aria-hidden />
          </Key>
          <Key label="speaker">
            <Volume2 aria-hidden />
          </Key>
          <Key label="add call">
            <Plus aria-hidden />
          </Key>
          <Key label="FaceTime">
            <Video aria-hidden />
          </Key>
          <Key label="contacts">
            <UserRound aria-hidden />
          </Key>
        </div>
        <div className="ph-row ph-row-center">
          <button type="button" className="ph-round ph-red" aria-label="Hang up" onClick={onHangUp}>
            <PhoneIcon className="ph-handset-down" aria-hidden />
          </button>
        </div>
      </>
    );
  } else if (incoming) {
    sub = "incoming call";
    controls = (
      <>
        <div className="ph-row">
          <Key label="Remind Me" small>
            <AlarmClock aria-hidden />
          </Key>
          <Key label="Message" small>
            <MessageCircle aria-hidden />
          </Key>
        </div>
        <div className="ph-row">
          <Labeled label="Decline">
            <button type="button" className="ph-round ph-red" aria-label="Decline" onClick={onDecline}>
              <PhoneIcon className="ph-handset-down" aria-hidden />
            </button>
          </Labeled>
          <Labeled label="Accept">
            <button type="button" className="ph-round ph-green ph-pulse" aria-label="Answer" onClick={onAnswer}>
              <PhoneIcon aria-hidden />
            </button>
          </Labeled>
        </div>
      </>
    );
  } else if (mode === "inbound") {
    sub = outcome === "ended" ? "Call ended" : "SNX Broadband";
    controls = (
      <div className="ph-row ph-row-center">
        <Labeled label="Call">
          <button type="button" className="ph-round ph-green" aria-label="Call SNX Broadband support" onClick={onDial}>
            <PhoneIcon aria-hidden />
          </button>
        </Labeled>
      </div>
    );
  } else if (outcome) {
    sub = outcome === "missed" ? "Missed call" : "Call ended";
    controls = (
      <div className="ph-row ph-row-center">
        <Labeled label="Call back">
          <button type="button" className="ph-round ph-green" aria-label="Call back" onClick={onDial}>
            <PhoneIcon aria-hidden />
          </button>
        </Labeled>
      </div>
    );
  } else {
    sub = "No incoming call";
  }

  return (
    <section className="phone" aria-label="Your phone">
      <div className="ph-screen">
        <div className="ph-island" aria-hidden />
        <div className="ph-status-bar">
          <span className="ph-status-left">
            <span className="ph-carrier" aria-label="Connected to SNX Broadband">
              SNX
            </span>
            <span className="ph-clock tabular">{clock}</span>
          </span>
          <span className="ph-status-right">
            {sms && (
              <button
                type="button"
                className="ph-status-sms"
                aria-label={showSms ? "Text message from SNX Broadband" : "Show text message from SNX Broadband"}
                onClick={() => dismiss(showSms)}
              >
                <MessageCircle aria-hidden />
              </button>
            )}
            <SignalBars />
            <span className="ph-net">5G</span>
            <Battery />
          </span>
        </div>
        {showSms && (
          <div className="ph-sms" role="status" aria-label="New text message">
            <span className="ph-sms-icon" aria-hidden>
              <MessageCircle />
            </span>
            <div className="ph-sms-body">
              <div className="ph-sms-head">
                <strong>SNX Broadband</strong>
                <span>now</span>
              </div>
              <p>{sms}</p>
            </div>
            <button type="button" className="ph-sms-close" aria-label="Dismiss text message" onClick={() => dismiss(true)}>
              <X aria-hidden />
            </button>
          </div>
        )}
        <div className="ph-call">
          <p className="ph-sub" role="status">
            {sub}
          </p>
          <p className="ph-number tabular">{SUPPORT_LINE.number}</p>
          {error && (
            <p className="ph-note ph-error" role="alert">
              {error}
            </p>
          )}
          <div className="ph-spacer" />
          <div className="ph-controls">{controls}</div>
        </div>
      </div>
    </section>
  );
}
