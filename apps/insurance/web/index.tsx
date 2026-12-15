// Insurance frontend: a call to Insuriox's claims line, filling the
// window. The claim can be filed with the assistant (a voice call, with a
// text chat for anyone who can't hear) or by hand without one. Either
// way it's the three-step claim form, as an accordion; on a call it fills in
// from whatever the caller says, then is walked step by step.
//
// Everything is kept in this browser (web/lib/saved.ts): the form, what's on
// screen, the transcript, and the call's id at Soniox. A reload, a dropped line
// or coming back later continues the same conversation (POST
// /interactions/resume); a dropped line reconnects by itself.
//
// Once a claim is filed, that conversation is over: the confirmation stays on
// screen, and Reset starts a new claim.
//
// The assistant sees the tablet as the app's state (web/lib/app-state.ts): the
// screen, the form and the focused field. Events only say what the person did.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { InteractionClientGrant, ConversationTranscriptItem } from "@soniox/client";
import { toolHandlersFor, useConversation, useConversationAppState } from "@soniox/react";
import { AppHeader, DebugPanel, type InteractionGrant, showcaseOptions, trackGoal, useConversationTracking } from "../../../shared/react/index.tsx";
import type { ClaimStatus } from "../shared/claims.ts";
import { check, fieldById, STEPS, type StepId, stepOf, type Values } from "../shared/form.ts";
import { TOOLS } from "../shared/tools.ts";
import { fieldsAskedIn } from "./lib/asked.ts";
import { ClaimAccordion } from "./accordion.tsx";
import { Assist } from "./assist.tsx";
import { CallBar, CallPill, type CallStatus, useElapsed } from "./call-bar.tsx";
import { Home } from "./home.tsx";
import { type Identity, NO_IDENTITY, Verify } from "./verify.tsx";
import { TestHints } from "./test-hints.tsx";
import { focusState, formState, screenState } from "./lib/app-state.ts";
import { FormStore } from "./lib/form-store.ts";
import { type Layout, type Line, load, save } from "./lib/saved.ts";
import "./styles.css";
import { InteractionToolError } from "@soniox/client";

/** What a verified caller can't change: it identifies them. */
const LOCKED = ["policy_number", "full_name", "date_of_birth"];

type Verification =
  | {
      verified: true;
      policy_number: string;
      policy: {
        holder: string;
        date_of_birth: string;
        address: string;
        email: string;
        phone: string;
        car: { make: string; model: string; year: string; plate: string; vin: string };
      };
    }
  | { verified: false; reason: string };

/** What's on file for a verified policy, as claim form values. */
const onFile = ({ policy_number, policy }: Extract<Verification, { verified: true }>): Values => ({
  policy_number,
  full_name: policy.holder,
  date_of_birth: policy.date_of_birth,
  address: policy.address,
  email: policy.email,
  phone: policy.phone,
  ...policy.car,
});

type Submission =
  | { submitted: true; claim_code: string; status: ClaimStatus }
  | { submitted: false; still_needed: string[]; invalid: Record<string, string> };

const SAVE_DELAY_MS = 300;
/** A dropped line is picked up again by the SDK: twice at most, after a moment. */
/** How close together her words and a show_fields call count as one question. */
const POINT_WINDOW_MS = 1500;

class ApiError extends InteractionToolError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api/insurance${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.message ?? `Request failed (${res.status})`);
  }

  return data as T;
}


/** The caller's time zone, for "yesterday at five". `?tz=America/Los_Angeles` overrides it. */
const timezone = () =>
  new URLSearchParams(location.search).get("tz") ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Delivery tags in Omnio's text, such as "[warm]", are for the voice, not the screen. */
const spoken = (t: string) => t.replace(/\[[a-z][a-z _-]*\]\s*/gi, "").trim();

/** A note between the lines of the call, such as a dropped line. */
type Note = { at: number; text: string };

/** This page's part of the transcript, with the notes in their places. */
function linesOf(timeline: readonly ConversationTranscriptItem[], notes: readonly Note[], prefix: string): Line[] {
  const lines = timeline.flatMap((item): (Line & { at: number })[] => {
    if (item.type === "user_input") return [{ at: item.at, id: `${prefix}-${item.id}`, who: "you", text: item.text, typed: item.typed }];
    if (item.type === "agent_output") {
      const t = spoken(item.text);
      if (!t) return [];
      const cut = item.state === "cancelled" && !/[.!?…]["”’)]*$/.test(t);
      return [{ at: item.at, id: `${prefix}-${item.id}`, who: "claire", text: cut ? `${t}…` : t }];
    }
    return [];
  });
  const marks = notes.map((n, i) => ({ at: n.at, id: `${prefix}-note-${i}`, who: "note" as const, text: n.text }));
  return [...lines, ...marks].sort((a, b) => a.at - b.at).map(({ at: _at, ...line }) => line);
}


export default function Insurance() {
  const [initial] = useState(load);
  const [store] = useState(() => {
    const s = new FormStore();
    s.load({ values: initial.values, source: initial.source, claim: initial.claim, locked: initial.locked, confirmed: initial.confirmed });
    return s;
  });
  const form = useSyncExternalStore(store.subscribe, store.getState);
  const [problem, setProblem] = useState<string | null>(null);
  // A filed claim shows its confirmation; the call-only screen exists only during a call; no form before verifying.
  const [layout, setLayout] = useState<Layout>(
    initial.claim ? "claim" : initial.layout === "claim" && initial.locked.length === 0 ? "verify" : initial.layout,
  );
  const [identity, setIdentityState] = useState<Identity>(NO_IDENTITY);
  // Tools read and write it between renders.
  const identityRef = useRef(identity);
  const setIdentity = (next: Identity | ((i: Identity) => Identity)) => {
    identityRef.current = typeof next === "function" ? next(identityRef.current) : next;
    setIdentityState(identityRef.current);
  };
  const [step, setStep] = useState<StepId>(initial.step);
  const [assist, setAssist] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const note = (text: string) => setNotes((n) => [...n, { at: Date.now(), text }]);

  // Tools can run while a render is pending; they read and write the screen through this.
  const view = useRef({ layout, step });
  view.current = { layout, step };
  /** The conversation's latest interaction at Soniox: the next call resumes it. */
  const interaction = useRef<string | null>(initial.interactionId);
  /** The transcript saved before this page loaded. This page's calls are in the SDK's transcript. */
  const earlier = useRef<Line[]>(initial.transcript);
  /** Line ids of this page, apart from the saved ones of earlier page loads. */
  const [page] = useState(() => `p${Date.now()}`);

  /** Change what's on screen now, so a tool answers only once it's shown. */
  const show = (next: Partial<{ layout: Layout; step: StepId }>) => {
    view.current = { ...view.current, ...next };
    flushSync(() => {
      if (next.layout) setLayout(next.layout);
      if (next.step) setStep(next.step);
    });
  };

  const verified = () => store.getState().locked.length > 0;

  /** Start on a claim: the verification screen first, then the form. */
  const startClaim = () => show({ layout: verified() ? "claim" : "verify", step: "parties" });

  /** Check who's filing; on a match, what's on file fills in the form and it opens at step 1. */
  const verify = async (who: Pick<Identity, "policy_number" | "full_name" | "date_of_birth">): Promise<Verification> => {
    const { policy_number, full_name, date_of_birth } = who;
    setIdentity({ policy_number, full_name, date_of_birth, checking: true, error: null });
    const result = await api<Verification>("/policies/verify", "POST", { policy_number, full_name, date_of_birth });
    if (!result.verified) {
      setIdentity((i) => ({ ...i, checking: false, error: result.reason }));
      return result;
    }
    setIdentity(NO_IDENTITY);
    const { values, source } = store.getState();
    store.load({ values: { ...values, ...onFile(result) }, source, claim: null, locked: LOCKED });
    show({ layout: "claim", step: "parties" });
    return result;
  };

  /** Steps open in order: a later one only once every step before it is confirmed. */
  const mustBeReachable = (target: (typeof STEPS)[number]) => {
    if (!store.reachable(target.id)) {
      throw new InteractionToolError(`Step ${target.number} can't open yet: the steps before it need to be confirmed first (confirm_step).`);
    }
  };

  /** The caller says a step is right: it turns green, and the next one opens. */
  const confirmStep = (id: StepId) => {
    store.confirm(id);
    const next = STEPS[STEPS.findIndex((s) => s.id === id) + 1];
    if (next) show({ layout: "claim", step: next.id });
    return next;
  };

  /** Tools that work on the form: only once the caller is verified. */
  const mustBeVerified = () => {
    if (!verified()) throw new InteractionToolError("Verify the caller first: set_identity with their policy number, full name and date of birth.");
  };

  const submit = async () => {
    if (!store.reachable("agreement")) throw new InteractionToolError("Steps 1 and 2 need to be confirmed before the claim can be filed.");
    const result = await api<Submission>("/claims", "POST", { values: store.getState().values });
    if (result.submitted) {
      flushSync(() => store.submitted(result.claim_code));
      trackGoal("claim_filed");
    }
    return result;
  };

  /** A new interaction, or the continuation of this conversation's last one. */
  const grant = async ({ resume_interaction_id: from }: { resume_interaction_id: string | null }): Promise<InteractionClientGrant> => {
    if (from) {
      try {
        return await api<InteractionGrant>("/interactions/resume", "POST", { interaction_id: from, timezone: timezone() });
      } catch (e) {
        // Gone at Soniox (or not ours): start a fresh conversation; the form is still here.
        if (!(e instanceof ApiError && e.status === 404)) throw e;
        interaction.current = null;
      }
    }
    return await api<InteractionGrant>("/interactions", "POST", { timezone: timezone(), verified: verified() });
  };

  // When she asks about fields without pointing at them (show_fields), point at them for her.
  const pointedAt = useRef(0);
  const pointAtAsked = (text: string) => {
    const said = Date.now();
    setTimeout(() => {
      // show_fields can come just before or just after the words: either way she pointed.
      if (pointedAt.current > said - POINT_WINDOW_MS || view.current.layout !== "claim") return;
      const { values, invalid } = store.getState();
      const asked = fieldsAskedIn(text, values, invalid);
      const target = stepOf(asked[0] ?? "");
      if (!target) return;
      show({ step: target.id });
      store.show(asked);
    }, POINT_WINDOW_MS);
  };

  const omnio = useConversation<InteractionGrant>({
    ...showcaseOptions,
    getGrant: grant,
    resumeOnConnectionLost: {},
    onEnded: (end) => end.cause === "connection_lost" && note("The line dropped. Reconnecting…"),
    onAgentOutputTextEnd: pointAtAsked,
    // What a tool changes on the tablet reaches the assistant as the app's state, ahead
    // of the tool's result: a result says what happened, not what the screen shows.
    toolHandlers: toolHandlersFor(TOOLS, {
      set_identity: async (args) => {
        if (verified()) return { verified: true, note: "Already verified." };
        if (view.current.layout !== "verify") show({ layout: "verify" });
        // Each value goes on screen as soon as its format checks out.
        const rejected: Record<string, string> = {};
        const next = { ...identityRef.current, error: null };
        for (const id of ["full_name", "date_of_birth", "policy_number"] as const) {
          const raw = (args[id] ?? "").trim();
          if (!raw) continue;
          const result = check(fieldById(id)!, raw, new Date());
          if ("error" in result) rejected[id] = result.error;
          else next[id] = String(result.value);
        }
        setIdentity(next);
        const missing = (["full_name", "date_of_birth", "policy_number"] as const).filter((id) => !next[id]);
        if (missing.length > 0) {
          return { rejected, still_missing: missing };
        }
        const result = await verify(next);
        if (!result.verified) {
          return { verified: false, reason: result.reason, rejected };
        }
        return { verified: true, note: "The claim form is open at step 1, with what's on file filled in." };
      },
      set_fields: (args) => {
        mustBeVerified();
        if (view.current.layout !== "claim") show({ layout: "claim" });
        const result = store.setByAgent(args);
        // The screen follows what's being talked about: everything saved on another step opens that step.
        const steps = new Set(Object.keys(result.saved).map((id) => stepOf(id)?.id));
        const [only] = steps;
        if (steps.size === 1 && only && only !== view.current.step && store.reachable(only)) show({ step: only });
        return result;
      },
      clear_fields: ({ ids }) => {
        mustBeVerified();
        return store.clearByAgent(ids);
      },
      undo: () => store.undo(),
      confirm_step: ({ step }) => {
        mustBeVerified();
        const target = STEPS.find((s) => s.number === step);
        if (!target) throw new InteractionToolError("Steps are 1, 2 and 3.");
        const next = confirmStep(target.id);
        return next ? { confirmed: `step ${target.number}`, opened: `step ${next.number}, ${next.title}` } : { confirmed: `step ${target.number}` };
      },
      go_to_step: ({ step }) => {
        mustBeVerified();
        const target = STEPS.find((s) => s.number === step);
        if (!target) throw new InteractionToolError("Steps are 1, 2 and 3.");
        mustBeReachable(target);
        show({ layout: "claim", step: target.id });
        return { shown: `step ${target.number}, ${target.title}` };
      },
      show_fields: ({ ids }) => {
        mustBeVerified();
        pointedAt.current = Date.now();
        const target = stepOf(ids[0] ?? "");
        if (target) {
          mustBeReachable(target);
          show({ layout: "claim", step: target.id });
        }
        return store.show(ids);
      },
      focus_field: ({ id }) => {
        mustBeVerified();
        pointedAt.current = Date.now();
        const target = stepOf(id);
        if (target) {
          mustBeReachable(target);
          show({ layout: "claim", step: target.id });
        }
        return store.spotlight(id);
      },
      submit_claim: async () => {
        mustBeVerified();
        const result = await submit();
        if (!result.submitted) {
          const first = stepOf(result.still_needed[0] ?? "");
          if (first) show({ layout: "claim", step: first.id });
          return result;
        }
        return {
          submitted: true,
          claim_code: result.claim_code,
          next_step: result.status.next_step,
        };
      },
      end_call: (_args, call) => {
        call.stopAfterPlayback();
        return "Hanging up once your goodbye has played.";
      },
    }),
  });
  useConversationTracking(omnio);
  const live = omnio.isLive;
  // Ending the call (stopping) still shows as on the call.
  const status: CallStatus =
    omnio.status === "resuming" ? "reconnecting" : omnio.status === "stopping" ? "live" : omnio.phase === "failed" ? "error" : omnio.status;
  const speaking = omnio.isAgentSpeaking;
  const hearing = `${omnio.hearing.final}${omnio.hearing.nonfinal}`.trim();

  // The SDK keeps the transcript of every call of this page, resumes included.
  const transcript = [...earlier.current, ...linesOf(omnio.transcript, notes, page)];

  useEffect(() => {
    if (omnio.interactionId) interaction.current = omnio.interactionId;
  }, [omnio.interactionId]);

  // Everything is saved in this browser, shortly after it changes.
  useEffect(() => {
    const t = setTimeout(
      () =>
        save({
          values: form.values,
          source: form.source,
          claim: form.claim,
          locked: form.locked,
          confirmed: form.confirmed,
          layout,
          step,
          interactionId: interaction.current,
          transcript,
        }),
      SAVE_DELAY_MS,
    );
    return () => clearTimeout(t);
  });

  // What the assistant sees of the tablet. It reads the latest of each at its next turn
  // (also the turn an event or a tool's result draws), and a change never makes it speak.
  useConversationAppState(omnio, "screen", screenState(layout, step, form, identity));
  useConversationAppState(omnio, "form", formState(form));
  useConversationAppState(omnio, "focus", focusState(form));

  /** Something the person did on screen, told to the assistant right away. */
  const tell = (content: string | Record<string, unknown>) => {
    if (live) void omnio.sendEvent("user", content);
  };

  const byHand = async (action: () => Promise<unknown> | unknown) => {
    try {
      await action();
      setProblem(null);
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const call = () => {
    // A call is about the claim: the verification screen (or the form, once verified) opens with it.
    startClaim();
    const from = interaction.current;
    if (!from) {
      void omnio.start();
      return;
    }
    if (transcript.length) note("Call continued");
    void omnio.resume({ interactionId: from });
  };

  const hangUp = () => void omnio.stop();

  const elapsed = useElapsed(status === "live");
  const callRunning = status === "live" || status === "connecting" || status === "reconnecting";
  // With no call, the pill holds the call button where the screen has none of its own.
  // Once the claim is filed the call is over: no call button, Reset starts a new claim.
  const callLabel = form.claim
    ? null
    : layout === "claim"
      ? interaction.current
        ? "Continue my call"
        : "Call now"
      : layout === "verify"
        ? "Call now"
        : null;
  // The call's pill: in the bar, or in the text chat's header while that's open (no chat button there).
  const pill = callRunning ? (
    <CallPill
      status={status}
      muted={omnio.microphoneMuted}
      speaking={speaking}
      elapsed={elapsed}
      onMute={() => {
        const muted = !omnio.microphoneMuted;
        omnio.setMicrophoneMuted(muted);
        void omnio.sendEvent("user", muted ? "The person muted their microphone." : "The person unmuted their microphone.");
      }}
      onChat={assist ? undefined : () => setAssist(true)}
      onHangUp={hangUp}
    />
  ) : callLabel ? (
    <CallPill
      status={status}
      muted={false}
      speaking={false}
      elapsed={elapsed}
      onMute={() => {}}
      onHangUp={() => {}}
      callLabel={callLabel}
      onCall={call}
    />
  ) : null;

  return (
    <div className="ins">
      <AppHeader title="Insurance claims" />
      <main className="ins-stage">
        <div className="ins-display">
          <CallBar pill={callRunning && assist ? null : pill} />
          <div className={assist ? "ins-body has-assist" : "ins-body"}>
            <div className="ins-screen">
              {layout === "claim" ? (
                <ClaimAccordion
                  state={form}
                  store={store}
                  step={step}
                  onStep={(next) => {
                    show({ step: next });
                    const target = STEPS.find((s) => s.id === next);
                    tell(`The person opened step ${target?.number}, ${target?.title}, on screen.`);
                  }}
                  onConfirm={(id) =>
                    byHand(() => {
                      const target = STEPS.find((s) => s.id === id);
                      const next = confirmStep(id);
                      tell(`The person confirmed step ${target?.number} on screen${next ? ` and opened step ${next.number}, ${next.title}` : ""}.`);
                    })
                  }
                  onSubmit={() =>
                    byHand(async () => {
                      const result = await submit();
                      if (!result.submitted) {
                        const first = result.still_needed[0];
                        const target = first ? stepOf(first) : undefined;
                        if (target && first) {
                          show({ step: target.id });
                          store.spotlight(first);
                        }
                      }
                      tell({ event: "claim_submitted_on_screen", ...result });
                    })
                  }
                />
              ) : layout === "verify" ? (
                <Verify
                  identity={identity}
                  onChange={(next) => setIdentity((i) => ({ ...i, ...next, error: null }))}
                  onSubmit={() =>
                    byHand(async () => {
                      const result = await verify(identity);
                      if (result.verified) {
                        tell({ event: "caller_verified_on_screen" });
                      }
                    })
                  }
                />
              ) : (
                <Home
                  status={status}
                  canContinue={Boolean(interaction.current) && transcript.length > 0}
                  onCall={call}
                />
              )}
              {problem && (
                <p className="ins-problem" role="alert">
                  {problem}
                </p>
              )}
            </div>
            {assist && (
              <Assist
                pill={pill}
                lines={transcript}
                hearing={hearing}
                canType={live}
                onSend={(message) => void omnio.sendUserText(message)}
                onClose={() => setAssist(false)}
              />
            )}
          </div>
        </div>
      </main>
      <TestHints />
      <DebugPanel omnio={omnio} />
    </div>
  );
}
