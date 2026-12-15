// The side panel: who the traveler is talking to (the assistant, or the support
// agent in a support chat) and what it's doing, the conversation, and the
// controls: a Talk button, and a message box that is always there (typing
// before a conversation starts one, without the microphone).
import { useEffect, useRef, useState } from "react";
import type { ConversationTranscriptItem } from "@soniox/client";
import type { UseConversationReturn } from "@soniox/react";
import { PERSONA } from "../shared/personas.ts";
import { AlertIcon, CheckIcon, ChevronDown, CrossIcon, HangUpIcon, MicIcon, MicOffIcon, PlaneIcon, SendIcon, VolumeIcon, VolumeOffIcon } from "./icons.tsx";
import type { InteractionGrant } from "../../../shared/protocol.ts";

const HIDDEN_TOOLS = new Set(["show_tab", "select_flights", "show_booking_step"]);
// airline_info shows as "Checking Soniox Air's rules".

function toolLabel(name: string, args: string): string {
  let a: Record<string, unknown> = {};
  try {
    a = JSON.parse(args || "{}");
  } catch {
    // keep the plain name
  }
  switch (name) {
    case "airline_info":
      return a.topic === "destinations" ? "Checking where we fly" : "Checking Soniox Air's rules";
    case "compare_days":
      return "Comparing days";
    case "search_flights":
      return `Searching flights ${a.from ?? ""} → ${a.to ?? ""}`;
    case "seat_map":
      return "Opening the seat map";
    case "choose_seats":
      return `Holding seats ${Array.isArray(a.seats) ? a.seats.join(", ") : ""}`;
    case "quote_booking":
      return "Preparing your review";
    case "find_booking":
      return `Looking up booking ${a.booking_code ?? ""}`;
    case "quote_bags":
      return "Pricing bags";
    case "quote_upgrade":
      return "Pricing an upgrade";
    case "quote_meal":
      return "Changing the meal";
    case "rebooking_options":
      return "Finding replacement flights";
    case "quote_rebooking":
      return "Preparing the rebooking";
    case "confirm":
      return "Confirming";
    case "enter_travelers":
      return "Filling in the traveler form";
    case "set_extras":
      return "Updating extras";
    case "edit_traveler_field":
      return "Correcting the form";
    case "select_flights":
      return "Selecting flights";
    case "show_tab":
      return "Switching the screen";
    case "end_call":
      return "Ending the conversation";
    default:
      return name;
  }
}

function describeEvent(content: string): string | null {
  try {
    const e = JSON.parse(content);
    if (e.tapped) {
      return `You ${e.tapped}`;
    }
    if (e.event === "flight cancelled") {
      return "Soniox Air cancelled a flight";
    }
  } catch {
    // not ours
  }

  return null;
}

/** Who the panel is talking to: the assistant (Skye), or the support agent (Alex) in a support chat. */
export interface Persona {
  name: string;
  role: string;
  /** Shown before anything's said, above the starters. */
  invite: string;
  starters: string[];
  /** The blue Talk button: talking to the assistant, or calling support. */
  talk: string;
  again: string;
}

export const ASSISTANT_PERSONA: Persona = {
  name: PERSONA.assistant,
  role: "Soniox Air assistant",
  invite: `Flights, your booking, or a cancelled trip: ask ${PERSONA.assistant}.`,
  starters: ["Find me a flight to Tokyo next week", "Add a checked bag to my booking", "Can my dog fly with me?"],
  talk: `Talk to ${PERSONA.assistant}`,
  again: `Continue with ${PERSONA.assistant}`,
};

export const SUPPORT_PERSONA: Persona = {
  name: PERSONA["support-agent"],
  role: "Soniox Air support",
  invite: `Bags, check-in, pets, delays, or a cancelled flight: chat with ${PERSONA["support-agent"]} at Soniox Air support.`,
  starters: ["Add a checked bag to my booking", "Can my dog fly with me?", "My flight was cancelled"],
  talk: "Call support instead",
  again: "Call support instead",
};

/** Strip voice directions like "[warm]" from what the agent said. */
const spoken = (text: string) => text.replace(/\[[^\]\d]{1,32}\]\s*/g, "").trim();

export function Assistant({
  who,
  omnio,
  onStart,
  onStarter,
  canResume,
  fresh,
  elsewhere,
}: {
  who: Persona;
  omnio: UseConversationReturn<InteractionGrant>;
  /** The Talk button: start by voice (asks for the microphone, and falls back to typing if refused). */
  onStart: (mode: "voice" | "chat") => void;
  /** Text typed or a starter tapped before a session: start one by chat (no microphone) and send it. */
  onStarter: (text: string) => void;
  canResume: boolean;
  /** Why this session started a new conversation instead of continuing the last one. */
  fresh: string | null;
  /** Another conversation is live (the support call): this one waits. */
  elsewhere: string | null;
}) {
  const { transcript: timeline, hearing, microphoneMuted: muted, microphoneStatus: microphone, speakerMuted } = omnio;
  const status = omnio.status === "resuming" ? "connecting" : omnio.status;
  const [draft, setDraft] = useState("");
  /** Small screens: the panel is a bottom sheet; this shows the conversation. */
  const [expanded, setExpanded] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // The text box grows with what's typed, up to a few lines, then scrolls.
  useEffect(() => {
    const el = box.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }
  }, [draft]);
  const scroller = useRef<HTMLDivElement>(null);
  const live = status === "live";
  const speaking = omnio.isAgentSpeaking;
  const results = new Map(timeline.flatMap((t) => (t.type === "tool_result" ? [[t.call_id, t.status] as const] : [])));
  // A call without a result yet is running.
  const working = timeline.some((t) => t.type === "tool_call" && !results.has(t.call_id));
  const caption = `${hearing.final} ${hearing.nonfinal}`.trim();

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [timeline.length, caption, timeline[timeline.length - 1]]);


  const [line, tone]: [string, "idle" | "live" | "busy" | "warn" | "bad"] =
    status === "connecting"
      ? ["Connecting…", "busy"]
      : status === "live"
        ? speaking
          ? ["Speaking", "live"]
          : caption
            ? ["Listening…", "live"]
            : working
              ? ["Working on it", "busy"]
              : microphone === "blocked"
                ? ["Mic blocked · chat only", "warn"]
                : microphone === "off"
                  ? ["Chat only", "live"]
                  : muted
                    ? ["Muted", "warn"]
                    : ["Listening", "live"]
        : omnio.error
          ? ["Couldn't connect", "bad"]
          : status === "ended"
            ? ["Conversation ended", "idle"]
            : ["Ready", "idle"];
  const said = timeline.some((t) => t.type === "user_input");

  return (
    <aside className={`al-assistant${expanded ? " is-expanded" : ""}`} aria-label={`${who.name}, ${who.role}`}>
      <header className="al-assistant-head">
        <span className="al-agent-avatar" aria-hidden>
          <PlaneIcon width={22} height={22} />
        </span>
        <div className="al-grow al-assistant-id">
          <div className="al-assistant-name">
            {who.name} <span>{who.role}</span>
          </div>
          <div className="al-status" aria-live="polite">
            <i className={`al-status-dot is-${tone}`} />
            <span className="al-small al-status-text">{line}</span>
          </div>
        </div>
        {live && (
          <button
            type="button"
            className={`al-head-btn${speakerMuted ? " is-off" : ""}`}
            onClick={() => omnio.setSpeakerMuted(!speakerMuted)}
            aria-pressed={speakerMuted}
            aria-label={speakerMuted ? `Play ${who.name}'s voice` : `Silence ${who.name}'s voice`}
            title={speakerMuted ? `${who.name}'s voice is off: click to hear it` : `${who.name}'s voice is on: click to read only`}
          >
            {speakerMuted ? <VolumeOffIcon width={18} height={18} /> : <VolumeIcon width={18} height={18} />}
          </button>
        )}
        <button type="button" className="al-sheet-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-label={expanded ? "Hide the conversation" : "Show the conversation"}>
          <ChevronDown width={20} height={20} />
        </button>
        {live && (
          <button type="button" className="al-hangup" onClick={() => void omnio.stop()} title="End the conversation">
            <HangUpIcon width={16} height={16} />
            End
          </button>
        )}
      </header>

      <div className="al-transcript" ref={scroller}>
        {fresh && status !== "idle" && (
          <div className="al-eventline is-note">
            {fresh === "setup_changed" ? `New conversation: ${who.name}'s setup changed since the last one.` : "New conversation: the last one couldn't be continued."}
          </div>
        )}
        {!said && status !== "connecting" && (
          <div className="al-empty-state">
            <p>{who.invite}</p>
            <div className="al-starters">
              {who.starters.map((t) => (
                <button key={t} type="button" onClick={() => (live ? void omnio.sendUserText(t) : onStarter(t))} disabled={Boolean(elsewhere)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}
        {timeline.map((t: ConversationTranscriptItem) => {
          switch (t.type) {
            case "agent_output":
              return spoken(t.text) ? (
                <div key={t.id} className={`al-bubble is-agent${t.state === "cancelled" ? " is-cut" : ""}`}>
                  {spoken(t.text)}
                  {t.state === "cancelled" && <span className="al-small al-muted"> · interrupted</span>}
                </div>
              ) : null;
            case "user_input":
              return (
                <div key={t.id} className="al-bubble is-user">
                  {t.text}
                </div>
              );
            case "tool_call": {
              // A call without a result yet is running.
              const state = results.get(t.call_id) ?? "running";
              return HIDDEN_TOOLS.has(t.name) ? null : (
                <div key={t.id} className={`al-toolchip is-${state}`}>
                  <span className="al-toolchip-icon">
                    {state === "ok" ? <CheckIcon width={14} height={14} /> : state === "error" ? <AlertIcon width={14} height={14} /> : state === "cancelled" ? <CrossIcon width={14} height={14} /> : null}
                  </span>
                  {toolLabel(t.name, t.arguments)}
                </div>
              );
            }
            case "event": {
              const text = describeEvent(t.content);

              return text ? (
                <div key={t.id} className="al-eventline">
                  {text}
                </div>
              ) : null;
            }
            default:
              return null;
          }
        })}
        {omnio.error && <div className="al-error">{omnio.error.message}</div>}
        {caption && live && <div className="al-bubble is-user is-hearing">{caption}</div>}
        {live && microphone === "blocked" && <div className="al-eventline is-note">The microphone is blocked, so it's chat only: type to {who.name} below.</div>}
      </div>

      <footer className="al-assistant-foot">
        {elsewhere && <p className="al-small al-muted al-center">{elsewhere}</p>}
        {/* Talk: starts a voice conversation, or turns the voice on in a typed one. Gone while the microphone is on. */}
        {(!live || microphone === "off") && (
          <button
            type="button"
            className="al-talk-btn"
            disabled={Boolean(elsewhere) || status === "connecting"}
            onClick={() => {
              if (live) {
                omnio.setSpeakerMuted(false);
                void omnio.openMicrophone();
              } else {
                onStart("voice");
              }
            }}
          >
            <MicIcon width={20} height={20} />
            {status === "connecting" ? `Connecting to ${who.name}…` : live ? `Talk to ${who.name}` : canResume ? who.again : who.talk}
          </button>
        )}
        <form
          className="al-composer"
          onSubmit={(e) => {
            e.preventDefault();
            const text = draft.trim().slice(0, 500);
            if (!text || elsewhere || status === "connecting") {
              return;
            }
            if (live) {
              void omnio.sendUserText(text);
            } else {
              onStarter(text);
            }
            setDraft("");
          }}
        >
          <textarea
            ref={box}
            className="al-type"
            rows={1}
            value={draft}
            maxLength={500}
            placeholder={`Message ${who.name}…`}
            aria-label={`Message to ${who.name}`}
            disabled={Boolean(elsewhere)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter makes a new line.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {live && microphone !== "off" && <MicToggle omnio={omnio} />}
          <button type="submit" className="al-send" disabled={!draft.trim() || Boolean(elsewhere) || status === "connecting"} aria-label="Send" title="Send (Enter)">
            <SendIcon width={18} height={18} />
          </button>
        </form>
        {canResume && !live && status !== "connecting" && <p className="al-small al-muted al-center">{who.name} remembers your earlier conversation.</p>}
      </footer>
    </aside>
  );
}

/**
 * The microphone: mute and unmute when it's on; "Voice" to turn it on in a
 * chat session (the browser asks then, not before); a quiet blocked state
 * when the browser refused it.
 */
export function MicToggle({ omnio, dark = false }: { omnio: UseConversationReturn<InteractionGrant>; dark?: boolean }) {
  const { microphoneStatus: microphone, microphoneMuted: muted } = omnio;
  const cls = dark ? "al-phone-btn" : "al-icon-btn";
  if (microphone === "blocked") {
    return (
      <button type="button" className={`${cls} is-blocked`} disabled title="The microphone is blocked in this browser: chat only" aria-label="Microphone blocked">
        <MicOffIcon width={18} height={18} />
        {!dark && <span>Mic blocked</span>}
      </button>
    );
  }
  if (microphone === "off") {
    return (
      <button type="button" className={cls} onClick={() => void omnio.openMicrophone()} title="Turn voice on (asks for the microphone)" aria-label="Turn voice on">
        <MicIcon width={18} height={18} />
        {!dark && <span>Voice</span>}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`${cls}${muted ? (dark ? " is-on" : " is-muted") : ""}`}
      onClick={() => omnio.setMicrophoneMuted(!muted)}
      aria-pressed={muted}
      aria-label={muted ? "Unmute the microphone" : "Mute the microphone"}
      title={muted ? "Microphone off: click to unmute" : "Microphone on: click to mute"}
    >
      {muted ? <MicOffIcon width={18} height={18} /> : <MicIcon width={18} height={18} />}
      {!dark && <span>{muted ? "Muted" : "Mic on"}</span>}
    </button>
  );
}
