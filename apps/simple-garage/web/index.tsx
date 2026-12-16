// Simple garage: a technician wearing smart glasses in a garage, with a car
// that has 3 to 5 faults to find and fix, drawn anew for every job. The view is what they see through the
// glasses; the mouse turns their head (click the view), the gaze is the middle
// of the view (a free pointer is the gaze). The voice guide in the glasses
// (web/voice) is always on: it starts with the page and leads them through the
// job; the job lives in the browser (job-store.ts).
import { useEffect, useMemo, useRef, useState } from "react";
import type { ConversationLogEntry } from "@soniox/client";
import { useConversation } from "@soniox/react";
import { AppHeader, DebugPanel, DesktopOnly, fetchGrant, resumeFields, showcaseOptions, trackGoal, trackProgress, useConversationTracking } from "../../../shared/react/index.tsx";
import type { InteractionGrant } from "../../../shared/protocol.ts";
import { jobCard } from "../shared/job.ts";
import { CAR_PARTS, CLASSIC_FAULTS, drawFaults, isPartId, isValidJob, type PartId, seeded } from "../shared/parts.ts";
import { Hud } from "./hud/Hud.tsx";
import { bearingText, locate, targetPoint } from "./hud/guide.ts";
import { createJobStore, type JobStore } from "./job-store.ts";
import { LoadingScreen } from "./LoadingScreen.tsx";
import { HudBridge } from "./voice/bridge.ts";
import { Dock } from "./voice/Dock.tsx";
import { describeIdle, EventPolicy, floorWords, focusWords, IDLE_MS, MotionPolicy, startHint } from "./voice/events.ts";
import { Outbox, RateBudget } from "./voice/outbox.ts";
import { annoyanceStep, calm, type MoodEvent, moodWords } from "./voice/annoyance.ts";
import { buildLook, focusView, standingAt } from "./voice/look.ts";
import { createToolHandlers, type Handler, jobView } from "./voice/tools.ts";
import type { ArrivalRun } from "./world/arrival.ts";
import type { GlassesRun } from "./world/glasses.ts";
import { POSES, poseFromQuery } from "./world/poses.ts";
import { createWorld, type World } from "./world/world.ts";
import "./simple-garage.css";

declare global {
  interface Window {
    /** The live world, for tests and the browser console. */
    __sg?: World;
    /** The assistant's tool handlers, for tests: `await window.__sgTools.look({})`. */
    __sgTools?: Record<string, Handler>;
    /** The job store, for tests and screenshots: `__sgJob.pick("box-08")`. */
    __sgJob?: JobStore;
    /** The centre of a car part, or of its empty place. */
    __sgPoint?: (partId: PartId) => unknown;
  }
}

// For automated screenshots.
const errors: string[] = ((window as unknown as { __sgErrors: string[] }).__sgErrors = []);
window.addEventListener("error", (e) => errors.push(e.message));
window.addEventListener("unhandledrejection", (e) => errors.push(String(e.reason)));

/** The car's parts in the field of view within 5 m, nearest first (never in registry order): for `look`. */
function partsInView(w: World, width: number, height: number): PartId[] {
  const eye = w.camera.position;
  const seen: { id: PartId; d: number }[] = [];
  for (const { id } of CAR_PARTS) {
    const point = targetPoint(w, { kind: "part", partId: id });
    if (!point) continue;
    const d = point.distanceTo(eye);
    if (d <= 5 && locate(w, point, width, height, 0).inView) seen.push({ id, d });
  }
  return seen.sort((a, b) => a.d - b.d).map((s) => s.id);
}

/**
 * How each job draws its faults: at random (3 to 5, at most two of a kind), or for screenshots and tests
 * `?faults=classic` (the first version's four), `?faults=id,id,...` (every job the same), `?jobseed=N` (a fixed sequence).
 */
function jobDraw(search: string): () => readonly PartId[] {
  const params = new URLSearchParams(search);
  const forced = params.get("faults");
  if (forced === "classic") return () => CLASSIC_FAULTS;
  const list = forced?.split(",").map((s) => s.trim()) ?? [];
  if (isValidJob(list)) return () => list;
  const seed = Number(params.get("jobseed"));
  const random = params.has("jobseed") && Number.isFinite(seed) ? seeded(seed) : Math.random;
  return () => drawFaults(random);
}

/** The arrival cutscene plays unless a pose is asked for (screenshots) or `?arrival=0`. */
const PLAY_ARRIVAL = (() => {
  const q = new URLSearchParams(location.search);
  return !q.has("pose") && q.get("arrival") !== "0";
})();
/** The fade to black and back, ms (simple-garage.css .sg-fade). */
const FADE_MS = 700;
/** The HUD powering on once the glasses are on, ms (simple-garage.css .sg-booting). */
const BOOT_MS = 1100;

/** Whether the browser lets the page use the microphone, or will ask: "prompt" where it cannot say. */
async function microphonePermission(): Promise<PermissionState> {
  try {
    return (await navigator.permissions.query({ name: "microphone" })).state;
  } catch {
    return "prompt";
  }
}

export default function SimpleGarage() {
  return (
    <DesktopOnly title="Smart glasses garage">
      <SimpleGarageApp />
    </DesktopOnly>
  );
}

function SimpleGarageApp() {
  const viewRef = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  // The opening (world/arrival.ts, world/glasses.ts), for every car: "arriving" while it drives in, "black" while
  // the view is faded out, "glasses" while the technician puts the glasses on, "waiting" with the glasses on but
  // dark until the guide connects (it starts only then: never during the cutscene). No HUD until it is over; then
  // the HUD powers on ("booting").
  const [cutscene, setCutscene] = useState<"arriving" | "black" | "glasses" | "waiting" | null>(PLAY_ARRIVAL ? "arriving" : null);
  const arrivalRun = useRef<ArrivalRun | null>(null);
  const glassesRun = useRef<GlassesRun | null>(null);
  /** Skipped: the view goes black at once, not over the fade. */
  const [cutBlack, setCutBlack] = useState(false);
  const skippedTo = useRef(false);
  const [booting, setBooting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const job = useMemo(() => createJobStore(Date.now, jobDraw(location.search)), []);
  const bridge = useMemo(() => new HudBridge(), []);

  // The parts the technician has reported to the assistant (any part; report_fault). Reset clears them.
  const reported = useMemo(() => ({ ids: [] as PartId[] }), []);
  useEffect(() => job.onEvent((event) => void (event.type === "reset" && (reported.ids = []))), [job, reported]);
  // The goal: the job complete (every fault fixed, everything cleared away). Each event after
  // that says so too: only the first counts, until a new job. On the way, each fault fixed is a
  // step (`fault_fixed`, how many of how many): the first fix of each fault only, so `done` only
  // grows, even when a spare comes off and goes back on.
  useEffect(() => {
    let done = job.snapshot().finishedAt !== null;
    let counted = new Set<PartId>(job.snapshot().fixed);
    return job.onEvent((event) => {
      if (event.type === "fitted" && event.fixedNow && !counted.has(event.partId)) {
        counted = new Set([...counted, event.partId]);
        trackProgress("fault_fixed", { done: counted.size, total: event.state.faults.length });
      }
      if (event.type === "reset") {
        done = false;
        counted = new Set(event.state.fixed);
      } else if ("complete" in event && event.complete && !done) {
        done = true;
        trackGoal("job_complete");
      }
    });
  }, [job]);

  // How fed up the guide is (voice/annoyance.ts): moved by the job events and by each idle reminder, a new job
  // starts calm. App state "annoyance", always set before the event that moved it goes out (the job listener
  // here is registered first; the idle reminder applies it first), so the guide's reply has the new mood.
  const setAppState = useRef<(name: string, content: string) => unknown>(() => {}); // Omnio's, once it exists (below)
  const [annoyance, setAnnoyance] = useState(calm);
  const mood = useRef(calm());
  const moveMood = useRef((event: MoodEvent) => {
    const next = annoyanceStep(mood.current, event);
    if (next === mood.current) return;
    mood.current = next;
    setAppState.current("annoyance", moodWords(next));
    setAnnoyance(next);
  });
  useEffect(() => {
    setAppState.current("annoyance", moodWords(mood.current));
    return job.onEvent((event) => moveMood.current(event));
  }, [job]);

  // The assistant's function tools.
  const tools = useMemo(
    () =>
      createToolHandlers({
        job: () => job.snapshot(),
        report: (partId) => {
          if (!reported.ids.includes(partId)) reported.ids = [...reported.ids, partId];
          job.found(partId, "voice"); // a sound part changes nothing
        },
        reported: () => reported.ids,
        now: () => Date.now(),
        look: () => {
          const { perception, world: w } = bridge;
          if (!perception || !w) return null;
          return buildLook(perception, bridge.model(), { x: w.camera.position.x, z: w.camera.position.z }, partsInView(w, perception.state.width, perception.state.height));
        },
        point: (target, label) => {
          const { perception, world: w } = bridge;
          const point = w && targetPoint(w, target);
          if (!w || !perception || !point) return null;
          bridge.point(target, label);
          const { width, height, scale } = perception.state;
          const at = locate(w, point, width, height, 40 * scale);
          return { inView: at.inView, direction: bearingText(at) };
        },
        clearPointers: () => bridge.clearPointers(),
        annoy: (why, severity) => {
          moveMood.current({ type: "ignored", why, severity });
          return mood.current;
        },
      }),
    [job, bridge, reported],
  );

  const omnio = useConversation<InteractionGrant>({
    ...showcaseOptions,
    // The job is in the browser: the backend is told how far it has got, for the instructions.
    resumeOnConnectionLost: {},
    getGrant: (context) => {
      const { faults, found, fixed } = job.snapshot();
      return fetchGrant("/api/simple-garage/interactions", { faults, found, reported: reported.ids, fixed, ...resumeFields(context) });
    },
    toolHandlers: tools,
  });
  useConversationTracking(omnio);
  const live = omnio.isLive;
  setAppState.current = omnio.setAppState;

  useEffect(() => {
    window.__sgTools = tools;
    window.__sgJob = job;
    return () => {
      delete window.__sgTools;
      delete window.__sgJob;
    };
  }, [tools, job]);

  // What the guide is told without asking (voice/events.ts), only while it is connected: only what the
  // technician picks up and what they fit (and Reset), paced by the outbox so the API never rate-limits them,
  // and held while the guide speaks so they never cut it off.
  const outboxRef = useRef<Outbox | null>(null);
  // one budget for the page, to stay on the safe side: a reconnect or Reset does not start from a full one
  const budget = useMemo(() => new RateBudget(), []);
  const agentSpeaking = omnio.isAgentSpeaking;
  const agentSpeakingRef = useRef(agentSpeaking);
  agentSpeakingRef.current = agentSpeaking;
  useEffect(() => outboxRef.current?.setHeld(agentSpeaking), [agentSpeaking]);
  useEffect(() => {
    if (!live) return;
    const policy = new EventPolicy();
    // a throw is urgent: it may interrupt the technician (the outbox also lets it past the hold)
    const outbox = new Outbox(
      (source, content, urgent) => void omnio.sendEvent(source, content, urgent ? { allowInterruptingUser: true } : undefined),
      Date.now,
      undefined,
      undefined,
      undefined,
      budget,
    );
    outbox.setHeld(agentSpeakingRef.current);
    outboxRef.current = outbox;
    // still too fast for the API (it drops the event): the outbox sends it again later, and slows down
    const onMessage = ({ dir, message }: ConversationLogEntry) => {
      if (dir === "in" && message.type === "event_rejected" && message.reason === "rate_limited") outbox.rejected();
    };
    const conversation = omnio.conversation;
    conversation.on("message", onMessage);
    // Nothing picked up, fitted, put down, binned or put back for IDLE_MS: the guide reminds them (it may then
    // point at what is needed next), and again every IDLE_MS while nothing happens; each reminder makes it more
    // annoyed. Any of those starts the wait again.
    let lastActivity = Date.now();
    let lastReminder = lastActivity;
    const offJob = job.onEvent((event) => {
      if (event.type !== "found" && event.type !== "landed") lastActivity = lastReminder = Date.now();
      // A reset is not told: the cutscene stops the guide, and the next conversation opens on the new job.
      if (event.type === "reset") {
        policy.reset(Date.now());
        outbox.clear();
        return;
      }
      outbox.push(policy.job(Date.now(), event));
    });
    const idle = setInterval(() => {
      const state = job.snapshot();
      const now = Date.now();
      if (state.finishedAt !== null) return;
      if (now - lastReminder < IDLE_MS) {
        // busy, but a broken part waits for the bin or things lie about: reminded now and then (CLEANUP_REMIND_MS)
        const reminder = policy.cleanupReminder(now, state);
        if (reminder) outbox.push([reminder]);
        return;
      }
      lastReminder = now;
      const seconds = Math.round((now - lastActivity) / 1000);
      moveMood.current({ type: "idle", seconds }); // the state first, then the reminder
      outbox.push([describeIdle(state, seconds)]);
    }, 5000);
    return () => {
      clearInterval(idle);
      offJob();
      conversation.off("message", onMessage);
      outbox.clear();
      outboxRef.current = null;
      bridge.clearPointers();
    };
  }, [live, omnio.sendEvent, omnio.conversation, budget, bridge, job]);

  // What the guide reads at its next turn without speaking (app state; only events make it talk):
  // "job" (the complaints, marked faults with their spares, what is in hand and off the car), "focus" (what the
  // technician looks at), "position" (where they stand, crouching or not), "annoyance" (above). The SDK paces
  // the updates.
  useEffect(() => {
    const put = (state = job.snapshot()) => setAppState.current("job", JSON.stringify(jobView(state, reported.ids)));
    put();
    return job.subscribe(put);
  }, [job, reported]);
  // "floor": how many items lie on the floor and which; at FLOOR_LIMIT, cleaning up comes first.
  useEffect(() => {
    let last = "";
    const put = (state = job.snapshot()) => {
      const words = floorWords(state);
      if (words !== last) setAppState.current("floor", (last = words));
    };
    put();
    return job.subscribe(put);
  }, [job]);
  useEffect(() => {
    if (!world) return;
    let last = { focus: "", position: "", at: 0 };
    return bridge.onFrame(() => {
      const now = Date.now();
      if (now - last.at < 250 || !bridge.perception) return;
      last.at = now;
      const seen = focusView(bridge.perception, bridge.model());
      const focus = seen ? `The technician is looking at ${focusWords(seen)}.` : "The technician is looking at nothing in particular.";
      const p = world.camera.position;
      const position = `The technician stands ${standingAt(p.x, p.z)}${world.controls.crouching ? ", crouching" : ""}.`;
      if (focus !== last.focus) setAppState.current("focus", (last.focus = focus));
      if (position !== last.position) setAppState.current("position", (last.position = position));
    });
  }, [world, bridge]);

  // Always on: the guide starts once the garage is there, and again whenever a conversation ends (its time
  // limit, a dropped connection). After an error it waits for a click on the pill (the orb).
  // Where the browser may ask for the microphone first, the pointer is the technician's until the guide is live,
  // fails or ends: mouse-look would hide it from the question (see the pointer, below).
  const startGuide = omnio.start;
  const [askingMic, setAskingMic] = useState(false);
  useEffect(() => {
    // never during the cutscene: it connects once the glasses are on ("waiting"), and they come on when it is there
    if (!world || (cutscene && cutscene !== "waiting") || omnio.error || omnio.isActive || omnio.status === "stopping") return;
    let cancelled = false;
    const timer = setTimeout(
      () =>
        void microphonePermission().then((state) => {
          if (cancelled) return;
          if (state !== "granted") setAskingMic(true);
          void startGuide();
        }),
      omnio.status === "ended" ? 1500 : 100,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [world, cutscene, omnio.status, omnio.error, omnio.isActive, startGuide]);
  useEffect(() => {
    if (live || omnio.error || omnio.status === "ended") setAskingMic(false);
  }, [live, omnio.error, omnio.status]);
  // The pointer: no mouse-look until the opening is over (a click there would take the pointer just as the
  // browser asks for the microphone), nor while it may be asking.
  useEffect(() => world?.controls.setLockAllowed(!cutscene && !askingMic), [world, cutscene, askingMic]);
  // A new car (Reset, "Start again") plays the cutscene again: the guide stops there, and a new conversation starts
  // once the glasses are back on (its opening line is the new job).
  const stopGuide = omnio.stop;
  useEffect(() => {
    if (cutscene !== "arriving" || !omnio.isActive || omnio.status === "stopping") return;
    void stopGuide();
  }, [cutscene, omnio.isActive, omnio.status, stopGuide]);

  // A car comes in: a new colour, the door up, the drive in; then black, the car in its place, the technician at the start.
  const arrive = (w: World) => {
    arrivalRun.current?.finish();
    w.paint.set(w.paint.random());
    const run = w.arrive();
    arrivalRun.current = run;
    setCutscene("arriving");
    void run.done.then(() => {
      if (arrivalRun.current !== run) return;
      setCutscene("black");
      setTimeout(() => {
        setCutBlack(false);
        if (arrivalRun.current !== run) return;
        run.finish();
        arrivalRun.current = null;
        w.controls.setPose(poseFromQuery(location.search) ?? POSES.start);
        // the technician puts the glasses on, then they wait for the guide
        setCutscene("glasses");
        const glasses = w.putOnGlasses();
        glassesRun.current = glasses;
        (window as { __sgGlasses?: GlassesRun }).__sgGlasses = glasses; // screenshots: __sgGlasses.seek(t)
        void glasses.done.then(() => {
          glassesRun.current = null;
          setCutscene("waiting");
        });
      }, skippedTo.current ? 120 : FADE_MS);
      skippedTo.current = false;
    });
  };
  // Every new job is a new car (Reset, "Start again").
  useEffect(() => {
    if (!world) return;
    return job.onEvent((event) => {
      if (event.type === "reset") arrive(world);
    });
  }, [world, job]);
  // The glasses come on only once the guide has connected (it starts connecting when they are on): the HUD powers
  // on. If it cannot connect (an error, no microphone) they come on with the error showing, so the job can start.
  useEffect(() => {
    if (cutscene !== "waiting") return;
    const on = () => {
      setCutscene(null);
      setBooting(true);
      setTimeout(() => setBooting(false), BOOT_MS);
    };
    if (!live && !omnio.error) return;
    const timer = setTimeout(on, 250);
    return () => clearTimeout(timer);
  }, [cutscene, live, omnio.error]);

  // Space, Esc or a click skips the drive (straight to black, the hint gone at once), and the glasses going on.
  // The key never reaches the controls (Space is jump): caught first, on the way down, and stopped there.
  useEffect(() => {
    if (cutscene !== "arriving" && cutscene !== "glasses") return;
    const skip = (e: Event) => {
      if (e instanceof KeyboardEvent && e.code !== "Space" && e.code !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (cutscene === "arriving") {
        skippedTo.current = true;
        setCutBlack(true);
        arrivalRun.current?.skip();
      } else glassesRun.current?.skip();
    };
    const swallow = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "Escape") e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", skip, true);
    window.addEventListener("keyup", swallow, true);
    viewRef.current?.addEventListener("pointerdown", skip, true);
    const view = viewRef.current;
    return () => {
      window.removeEventListener("keydown", skip, true);
      window.removeEventListener("keyup", swallow, true);
      view?.removeEventListener("pointerdown", skip, true);
    };
  }, [cutscene]);

  // Pointers that have done their job come down; Reset clears them all.
  useEffect(() => job.subscribe((state) => bridge.settle(state)), [job, bridge]);
  // The physics says an item hit the floor: the job flags it once, until it is picked up (a throw is told then).
  useEffect(() => world?.onLanded((item, thrown) => job.landed(item, thrown)), [world, job]);
  useEffect(() => job.onEvent((event) => void (event.type === "reset" && bridge.clearPointers())), [job, bridge]);

  // The glasses' accelerometer: crouching, standing, walking (voice/events.ts decides what is news).
  useEffect(() => {
    if (!world) return;
    const policy = new MotionPolicy();
    const timer = setInterval(() => {
      const p = world.camera.position;
      for (const event of policy.sample(Date.now(), { crouching: world.controls.crouching, moving: world.controls.moving, x: p.x, z: p.z })) bridge.reportMotion(event);
    }, 100);
    return () => clearInterval(timer);
  }, [world, bridge]);

  useEffect(() => {
    let cancelled = false;
    let created: World | null = null;
    let unsubscribe = () => {};
    setLoadError(null);
    createWorld(viewRef.current!).then((w) => {
      if (cancelled) return w.dispose();
      created = w;
      // The shelf and the car follow the job. `?repaired=all` or `?repaired=id,id` forces repaired parts (screenshots).
      const forced = new URLSearchParams(location.search).get("repaired");
      // Every candidate this job did not draw is sound (its repaired version), and so is every fault fixed;
      // the spares and parts the hands moved are where they were left (world/items.ts).
      const repaired = forced === "all" ? "all" : forced ? new Set(forced.split(",").filter(isPartId) as PartId[]) : undefined;
      const show = (state = job.snapshot()) => w.setJob(state, repaired);
      show();
      unsubscribe = job.subscribe(show);
      const gaze = new URLSearchParams(location.search).get("gaze")?.split(",").map(Number);
      if (gaze?.length === 2 && gaze.every(Number.isFinite)) w.controls.setGaze(gaze[0], gaze[1]);
      window.__sg = w;
      window.__sgPoint = (partId) => targetPoint(w, { kind: "part", partId });
      if (PLAY_ARRIVAL) arrive(w);
      else w.paint.set(w.paint.random());
      setWorld(w);
    }, (e: unknown) => {
      if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      cancelled = true;
      unsubscribe();
      arrivalRun.current = null;
      created?.dispose();
      delete window.__sg;
      delete window.__sgPoint;
      setWorld(null);
    };
  }, [job]);

  return (
    <div className="sg">
      {/* Nothing of the garage in the bar: the title only names the tab. */}
      <AppHeader title="Smart glasses garage" />
      <main className={`sg-main${booting ? " sg-booting" : ""}`}>
        <div className={`sg-view${world && !cutscene && !askingMic ? " is-gaze" : ""}`} ref={viewRef} />
        <LoadingScreen world={world} error={loadError} />
        <div className={`sg-fade${cutscene === "black" ? " on" : ""}${cutBlack ? " instant" : ""}`} aria-hidden />
        {!cutBlack && (cutscene === "arriving" || cutscene === "glasses") && <p className="sg-skip">Space to skip</p>}
        {cutscene === "waiting" && (
          <div className="sg-connecting" role="status">
            <i className="sg-spinner" aria-hidden />
            <span>Connecting the guide…</span>
          </div>
        )}
        {world && !cutscene && (
          <Hud world={world} job={job} bridge={bridge}>
            <Dock omnio={omnio} annoyance={annoyance.score} onReconnect={() => void omnio.start()} onMute={() => omnio.setMicrophoneMuted(!omnio.microphoneMuted)} />
          </Hud>
        )}
      </main>
      <DebugPanel omnio={omnio} />
    </div>
  );
}
