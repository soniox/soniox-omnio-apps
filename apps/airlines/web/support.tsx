// Get support: straight to something useful. Without a booking open: check a
// flight's status, or reach the support agent by chat or call. With one: its live status, and for a
// cancelled flight the free rebooking. The airline's incoming call rings here.
import { useEffect, useState } from "react";
import type { IncomingCall } from "../shared/types.ts";
import type { Act } from "./book.tsx";
import type { UseConversationReturn } from "@soniox/react";
import { MicToggle } from "./assistant.tsx";
import { ChatIcon, HangUpIcon, HeadsetIcon, MicIcon, PhoneIcon, PlaneIcon, SendIcon, VolumeIcon, VolumeOffIcon } from "./icons.tsx";
import { bookingPill, segmentPill } from "./manage.tsx";
import type { Screen } from "./screen.ts";
import { shortDate } from "../shared/format.ts";
import { PERSONA } from "../shared/personas.ts";
import { Done, FlightLine, QuoteCard, Section } from "./ui.tsx";
import { usePointing } from "./pointing.tsx";
import type { InteractionGrant } from "../../../shared/protocol.ts";

interface Props {
  screen: Screen;
  act: Act;
  call: IncomingCall | null;
  live: boolean;
  onAnswer: () => void;
  onDecline: () => void;
  /** "voice" asks for the microphone (falling back to typing if refused); "chat" never does. */
  onCall: (mode: "voice" | "chat") => void;
  onLookup: (code: string, lastName: string) => void;
  /** Chat support: the support agent in the side panel, typed. */
  onChat: () => void;
  /** The support agent's session: a phone call here, or a chat in the side panel. */
  phone: UseConversationReturn<InteractionGrant>;
  /** The support session is a phone call (shown here), not a chat (shown in the side panel). */
  onCallNow: boolean;
  fresh: string | null;
  lookup: { code: string; lastName: string };
  busy: boolean;
  error: string | null;
}

const ALEX = PERSONA["support-agent"];

export function Support({ screen, act, call, live, onAnswer, onDecline, onCall, onChat, onLookup, lookup, busy, error, phone, onCallNow, fresh }: Props) {
  const point = usePointing();
  const [form, setForm] = useState(lookup);
  const b = screen.booking;
  const who = b ? { booking_code: b.code, last_name: b.lastName } : null;
  // Rebooking quotes live here; in a support call or chat, changes to the booking (bags, meal, upgrade) are shown here too.
  const quote = screen.quote && (screen.quote.kind === "rebook" || (phone.status === "live" && screen.quote.kind !== "booking")) ? screen.quote : null;
  const cancelled = b?.segments.filter((s) => s.status === "cancelled") ?? [];
  // Our call wasn't finished (missed, declined, or dropped) and the flight is still cancelled: offer to call back.
  const missed = Boolean(call && (call.status === "missed" || call.status === "answered") && !live && b?.code === call.code && b.status === "disrupted");
  const [lookupOpen, setLookupOpen] = useState(false);
  const compact = Boolean(b) && !lookupOpen;

  return (
    <div className="al-stack">
      {onCallNow && <PhoneCall phone={phone} fresh={fresh} />}
      {call?.status === "ringing" && !onCallNow && (
        <section className="al-call al-rise" aria-live="assertive">
          <div className="al-call-ring" aria-hidden>
            <HeadsetIcon width={26} height={26} />
          </div>
          <div className="al-grow">
            <span className="al-eyebrow">Incoming call</span>
            <h2>Soniox Air</h2>
            <p>
              Calling {call.to} about booking {call.code}
            </p>
          </div>
          <button type="button" className="al-btn is-bad is-big" onClick={onDecline}>
            <HangUpIcon /> Decline
          </button>
          <button type="button" className="al-btn is-ok is-big" onClick={onAnswer}>
            <MicIcon /> Answer
          </button>
        </section>
      )}
      {missed && (
        <section className="al-call is-missed al-rise">
          <div className="al-grow">
            <span className="al-eyebrow">{call!.status === "missed" ? "Missed call" : "Call ended"}</span>
            <h2>Soniox Air called about {call!.code}</h2>
            <p>{ALEX} at support knows what it's about, no need to explain.</p>
          </div>
          <button type="button" className="al-btn is-brand is-big" onClick={() => onCall("voice")}>
            <MicIcon /> Call back
          </button>
        </section>
      )}

      {!compact && (
      <div className="al-support-row">
        <section className="al-section al-rise">
          <h2 className="al-card-title">Flight status</h2>
          <p className="al-muted al-small">Booking code and last name: see your flights, and rebook a cancelled one for free.</p>
          <form
            className="al-status-form"
            onSubmit={(e) => {
              e.preventDefault();
              onLookup(form.code, form.lastName);
            }}
          >
            <input
              className="al-code-input"
              aria-label="Booking code"
              placeholder="Booking code"
              value={form.code}
              maxLength={8}
              autoComplete="off"
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              required
            />
            <input aria-label="Last name" placeholder="Last name" value={form.lastName} maxLength={40} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
            <button type="submit" className="al-btn is-brand" disabled={busy}>
              Check
            </button>
          </form>
          {!b && error && (
            <p className="al-error" role="alert">
              {error}
            </p>
          )}
        </section>

        {!onCallNow && (
          <section className="al-section al-talk al-rise">
            <span className="al-talk-icon">
              <HeadsetIcon width={26} height={26} />
            </span>
            <div>
              <h2 className="al-card-title">Get help</h2>
              <p className="al-muted al-small">Bags, check-in, pets, delays, or a cancelled flight. Chat with {ALEX} at Soniox Air support, or call.</p>
            </div>
            <div className="al-call-choices">
              <button type="button" className="al-btn" onClick={onChat} disabled={live} title={`${ALEX} in the side panel: type, no microphone needed`}>
                <ChatIcon width={18} height={18} /> Chat
              </button>
              <button type="button" className="al-btn is-cta" onClick={() => onCall("voice")} disabled={live}>
                <PhoneIcon width={18} height={18} /> Call
              </button>
            </div>
          </section>
        )}
      </div>
      )}

      {compact && !onCallNow && (
        <div className="al-callbar al-rise">
          <HeadsetIcon width={20} height={20} />
          <span className="al-grow">Questions about this booking? Chat with {ALEX} at support, or call.</span>
          <button type="button" className="al-btn" onClick={onChat} disabled={live}>
            <ChatIcon width={18} height={18} /> Chat
          </button>
          <button type="button" className="al-btn is-cta" onClick={() => onCall("voice")} disabled={live}>
            <PhoneIcon width={18} height={18} /> Call
          </button>
        </div>
      )}

      {b && (
        <Section
          title={`Booking ${b.code}`}
          subtitle={b.passengers.map((p) => `${p.firstName} ${p.lastName}`).join(", ")}
          right={
            <div className="al-head-right">
              {bookingPill(b)}
              <button type="button" className="al-link" onClick={() => setLookupOpen(!lookupOpen)}>
                {lookupOpen ? "Hide" : "Other booking"}
              </button>
            </div>
          }
          tone={cancelled.length ? "bad" : undefined}
        >
          <div className="al-list">
            {b.segments.map((s) => (
              <div key={s.segmentId} className={`al-segment${s.status === "cancelled" ? " is-bad" : s.status === "replaced" ? " is-replaced" : ""}`}>
                <FlightLine flight={s.flight} cabin={s.cabin} extra={segmentPill(s)} />
                {s.status === "cancelled" && (
                  <div className="al-segment-foot">
                    <span className="al-small al-bad">Cancelled because of {s.disruption ?? "operational reasons"}. Rebooking is free.</span>
                    {screen.rebooking?.segmentId !== s.segmentId && (
                      <button type="button" className="al-btn is-brand" disabled={busy} onClick={() => act("rebooking_options", { ...who, segment_id: s.segmentId })}>
                        Find a new flight
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {b && screen.rebooking && !quote && (
        <Section title="Pick a new flight" subtitle="Same route, that day and the next. Free, and the rest of your trip stays as it is.">
          {screen.rebooking.options.length ? (
            <div className="al-options">
              {screen.rebooking.options.map((f, i) => (
                <button
                  key={f.flightId}
                  type="button"
                  className="al-option-card"
                  disabled={busy}
                  onClick={() => act("quote_rebooking", { ...who, segment_id: screen.rebooking!.segmentId, flight_id: f.flightId })}
                  {...point(`replacement option ${i + 1}: ${f.flightId}, departs ${f.depart} on ${f.date}`)}
                >
                  <span className="al-option">{i + 1}</span>
                  <span className="al-grow">
                    <b>
                      {f.depart} → {f.arrive}
                      {f.arriveDate !== f.date && <sup className="al-bad">+1</sup>}
                    </b>
                    <span className="al-small al-muted">
                      {f.number} · {shortDate(f.date)}
                    </span>
                  </span>
                  <span className="al-pill is-ok">Free</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="al-empty">No replacement flights with room for everyone. You're entitled to a full refund.</p>
          )}
        </Section>
      )}

      {quote && <QuoteCard quote={quote} busy={busy} error={error} onConfirm={() => act("confirm", { quote_id: quote.quoteId })} />}
      {b && !quote && error && (
        <p className="al-error" role="alert">
          {error}
        </p>
      )}
      {screen.done && screen.tab === "support" && <Done text={screen.done} />}
    </div>
  );
}

/** The support call in progress: who you're talking to, how long, what's being said, mute and hang up. */
function PhoneCall({ phone, fresh }: { phone: UseConversationReturn<InteractionGrant>; fresh: string | null }) {
  const { status, transcript: timeline, hearing, interactionId } = phone;
  const [since] = useState(() => Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);

    return () => clearInterval(t);
  }, []);
  const secs = Math.floor((Date.now() - since) / 1000);
  const lastAgent = [...timeline].reverse().find((t) => t.type === "agent_output");
  const speaking = phone.isAgentSpeaking;
  const caption = `${hearing.final} ${hearing.nonfinal}`.trim();

  return (
    <section className="al-phone al-rise" aria-live="polite" data-interaction={interactionId ?? ""}>
      <span className="al-agent-avatar is-on-dark" aria-hidden>
        <PlaneIcon width={24} height={24} />
      </span>
      <div className="al-grow">
        <span className="al-phone-status">
          <i className={`al-status-dot ${status === "connecting" || status === "resuming" ? "is-busy" : "is-live"}`} />
          {status === "connecting" ? "Calling…" : status === "resuming" ? "Reconnecting…" : `${speaking ? `${ALEX} is speaking` : "On the line"} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`}
        </span>
        <h2>Soniox Air support</h2>
        <p className="al-phone-caption">
          {caption ? `You: ${caption}` : lastAgent?.type === "agent_output" ? `${ALEX}: ${lastAgent.text.replace(/\[[^\]\d]{1,32}\]\s*/g, "")}` : `Connecting you to ${ALEX}…`}
        </p>
        {status === "live" && phone.microphoneStatus !== "on" && <PhoneTyping phone={phone} />}
        {fresh && status === "live" && <p className="al-small al-phone-note">{fresh === "setup_changed" ? "A new support conversation: the line's setup changed since your last call." : "A new support conversation: the last call couldn't be continued."}</p>}
      </div>
      <div className="al-phone-buttons">
        <MicToggle omnio={phone} dark />
        <button
          type="button"
          className={`al-phone-btn${phone.speakerMuted ? " is-on" : ""}`}
          onClick={() => phone.setSpeakerMuted(!phone.speakerMuted)}
          aria-pressed={phone.speakerMuted}
          aria-label={phone.speakerMuted ? `Play ${ALEX}'s voice` : `Silence ${ALEX}'s voice`}
        >
          {phone.speakerMuted ? <VolumeOffIcon /> : <VolumeIcon />}
        </button>
        <button type="button" className="al-phone-btn is-hangup" onClick={() => void phone.stop()} aria-label="Hang up">
          <HangUpIcon />
        </button>
      </div>
    </section>
  );
}

/** Typing on the support line, when there's no microphone (chat mode, or it was blocked). */
function PhoneTyping({ phone }: { phone: UseConversationReturn<InteractionGrant> }) {
  const [text, setText] = useState("");

  return (
    <form
      className="al-phone-typing"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) {
          void phone.sendUserText(text.trim().slice(0, 500));
          setText("");
        }
      }}
    >
      <input value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder={phone.microphoneStatus === "blocked" ? `Microphone blocked: type to ${ALEX}` : `Type to ${ALEX}`} aria-label={`Message to ${ALEX}`} />
      <button type="submit" disabled={!text.trim()} aria-label="Send">
        <SendIcon width={18} height={18} />
      </button>
    </form>
  );
}
