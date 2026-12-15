// Phone support frontend: just your phone, voice only, and a switch on top.
//   Inbound:  you call Soniox Broadband's support line.
//   Outbound: Soniox Broadband calls you; the phone rings at once. After
//             a missed or finished call, "Call back" dials the support line.
// All calls are one conversation with the agent (the backend resumes it).
// Calls go through the backend's phone line gateway (server/line.ts), which
// carries them to Omnio as 8 kHz μ-law, the way a SIP trunk would.
import { useConversation } from "@soniox/react";
import { useEffect, useRef, useState } from "react";
import { AppHeader, DebugPanel, fetchGrant, showcaseOptions, trackGoal, useConversationTracking } from "../../../shared/react/index.tsx";
import type { Snapshot } from "../shared/types.ts";
import { type Mode, Phone } from "./phone.tsx";
import { ringback, ringtone } from "./tones.ts";
import "./styles.css";
import type { InteractionGrant } from "../../../shared/protocol.ts";

async function post<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/phone-support${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.message ?? `Request failed (${res.status})`);
  }

  return data as T;
}

export default function PhoneSupport() {
  const [state, setState] = useState<Snapshot | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("inbound");
  /** After a call: what the phone shows ("Call ended", or "Missed call" on the Outbound tab). Switching tabs clears it. */
  const [outcome, setOutcome] = useState<"missed" | "ended" | null>(null);
  /** Which grant the next call uses: dialing the support line, or answering our call. Read when the session starts. */
  const nextCall = useRef<"dial" | "answer">("dial");

  useEffect(() => {
    const source = new EventSource("/api/phone-support/events");
    source.addEventListener("state", (e) => setState(JSON.parse((e as MessageEvent).data) as Snapshot));

    return () => source.close();
  }, []);

  // The handset: the SDK joins the backend's phone line gateway (server/line.ts), which speaks
  // the public protocol. No tools here: the gateway runs them.
  const omnio = useConversation<InteractionGrant>({
    ...showcaseOptions,
    getGrant: () => fetchGrant(`/api/phone-support${nextCall.current === "answer" ? "/callback/answer" : "/calls"}`),
  });
  // The tools run in the gateway: the handset hears of no tool call.
  useConversationTracking(omnio);
  const { status } = omnio;

  // The goal: a repaired line the customer confirmed works (its ticket resolved).
  const resolved = useRef(new Set<string>());
  useEffect(() => {
    for (const ticket of state?.tickets ?? []) {
      if (ticket.status !== "resolved" || resolved.current.has(ticket.ticketId)) continue;
      resolved.current.add(ticket.ticketId);
      trackGoal("line_fixed");
    }
  }, [state]);
  const inCall = omnio.isActive;
  const ringing = mode === "outbound" && Boolean(state?.incoming) && !inCall;

  // Ringing stopped without an answer (declined, or nobody picked up): a missed call.
  const wasRinging = useRef(false);
  useEffect(() => {
    if (wasRinging.current && !ringing && !inCall) {
      setOutcome("missed");
    }
    wasRinging.current = ringing;
  }, [ringing, inCall]);
  // A call finished, on either tab. Only on the change to "ended": the SDK's status stays
  // "ended" after a tab switch, which clears the outcome.
  const lastStatus = useRef(status);
  useEffect(() => {
    if (status === "ended" && lastStatus.current !== "ended") {
      setOutcome((o) => o ?? "ended");
    }
    lastStatus.current = status;
  }, [status]);

  // The ringtone while the callback rings; the ringback while dialing support, until it picks up.
  const stopTone = useRef<(() => void) | null>(null);
  const playing = useRef<"ringback" | "ringtone" | null>(null);
  const tone = (kind: "ringback" | "ringtone" | null) => {
    if (playing.current === kind) {
      return;
    }
    stopTone.current?.();
    stopTone.current = kind === "ringback" ? ringback() : kind === "ringtone" ? ringtone() : null;
    playing.current = kind;
  };
  useEffect(() => {
    tone(ringing ? "ringtone" : status === "connecting" && nextCall.current === "dial" ? "ringback" : null);
  }, [ringing, status]);
  useEffect(() => () => tone(null), []);

  const act = async (what: () => Promise<unknown>) => {
    try {
      const result = await what();
      if (result && typeof result === "object" && "revision" in result) {
        setState(result as Snapshot);
      }
      setProblem(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  /** Outbound rings the phone right away (again, if pressed while already on Outbound). Inbound stops any ringing. */
  const switchTo = (next: Mode) => {
    setMode(next);
    setOutcome(null);
    if (next === "outbound") {
      void act(() => post<Snapshot>("/callback/start"));
    } else if (state?.incoming) {
      void act(() => post<Snapshot>("/callback/decline"));
    }
  };

  return (
    <div className="ps">
      <AppHeader title="Internet support by phone" />
      {problem && (
        <p className="ps-problem" role="alert">
          {problem}
        </p>
      )}
      <main className="ps-main">
        {state ? (
          <div className="ps-app">
            <div className="ps-switch" role="radiogroup" aria-label="Call direction">
              {(["inbound", "outbound"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  className={mode === m ? "is-on" : undefined}
                  disabled={inCall}
                  onClick={() => switchTo(m)}
                >
                  {m === "inbound" ? "Inbound" : "Outbound"}
                </button>
              ))}
            </div>
            <Phone
              sms={
                state?.tickets[0]?.status === "escalated"
                  ? `Your case ${state.tickets[0].ticketId} is now with one of our technicians. A person will call you back as soon as possible.`
                  : null
              }
              mode={mode}
              status={status}
              error={omnio.error?.message ?? null}
              incoming={ringing}
              outcome={outcome}
              dialing={nextCall.current === "dial"}
              muted={omnio.microphoneMuted}
              onToggleMute={() => omnio.setMicrophoneMuted(!omnio.microphoneMuted)}
              onDial={() => {
                nextCall.current = "dial";
                setOutcome(null);
                omnio.setMicrophoneMuted(false);
                void omnio.start();
              }}
              onHangUp={() => void omnio.stop()}
              onAnswer={() => {
                nextCall.current = "answer";
                omnio.setMicrophoneMuted(false);
                void omnio.start();
              }}
              onDecline={() => act(() => post<Snapshot>("/callback/decline"))}
            />
          </div>
        ) : (
          <p>Loading…</p>
        )}
      </main>
      <DebugPanel omnio={omnio} />
    </div>
  );
}
