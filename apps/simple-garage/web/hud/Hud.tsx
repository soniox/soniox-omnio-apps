// The glasses' HUD: a DOM layer over the 3D view. React renders the static
// frame, the job card and the panels; overlay.ts moves the
// parts that follow the gaze imperatively. The
// technician's hands are the mouse (in mouse-look): a click takes, fits or puts
// down, a right-click throws (`act`); all go through the job store. The prompt
// on the focus (overlay.ts, handsPrompt in logic.ts) shows what a click does.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { heldLabel, type JobState, placeOf } from "../../shared/job.ts";
import { getPart, isCandidate } from "../../shared/parts.ts";
import type { JobStore } from "../job-store.ts";
import type { HudBridge } from "../voice/bridge.ts";
import type { World } from "../world/world.ts";
import type { HudEvent } from "./core.ts";
import { createGuide } from "./guide.ts";
import { installHighlight } from "./highlight.ts";
import { ARM_REACH, buildModel, FoundTracker, type HudModel } from "./logic.ts";
import { createOverlay } from "./overlay.ts";
import { CreditsButton, CreditsOverlay, EndScreen, JobCard, Toast, type ToastState } from "./panels.tsx";
import { createPerception, type Perception } from "./perception.ts";
import logoUrl from "../assets/sonis-garage-wireframe.svg";
import "./hud.css";


const TOAST_MS = 4200;
const FADE_MS = 400;

/**
 * `bridge` connects the voice assistant: the HUD attaches what the glasses see
 * and draws the assistant's pointers. `children` (the voice dock) are drawn
 * inside the HUD, on its scale.
 */
export function Hud({ world, job, bridge, children }: { world: World; job: JobStore; bridge?: HudBridge; children?: ReactNode }) {
  const dynamicRef = useRef<HTMLDivElement>(null);
  const [mouseLook, setMouseLook] = useState(false);
  const [log, setLog] = useState<object[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [state, setState] = useState<JobState>(job.snapshot());
  const [toast, setToast] = useState<ToastState | null>(null);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const closeCredits = useCallback(() => setCreditsOpen(false), []);

  useEffect(() => job.subscribe(setState), [job]);

  useEffect(() => {
    let model: HudModel = buildModel(job.snapshot());
    let modelFor = job.snapshot();
    const getModel = () => {
      const snap = job.snapshot();
      if (snap !== modelFor) {
        modelFor = snap;
        model = buildModel(snap);
      }
      return model;
    };

    const perception: Perception = createPerception(world, getModel);
    // Looking at a fault for a while, close enough, finds it.
    const found = new FoundTracker();
    const unFound = perception.onUpdate(() => {
      const id = found.tick(Date.now(), job.snapshot(), perception.core.focused, perception.state.focusDistance);
      if (id) job.found(id);
    });
    const unHighlight = installHighlight(world, perception);
    const unOverlay = createOverlay(dynamicRef.current!, perception);
    bridge?.attach(world, perception, getModel);
    const unGuide = bridge ? createGuide(dynamicRef.current!, world, perception, bridge) : null;

    const unUpdate = perception.onUpdate(() => setMouseLook(world.controls.mouseLook));
    const addLog = (entry: object) => setLog((previous) => [entry, ...previous].slice(0, 14));
    const unEvents = perception.subscribe((event: HudEvent) => addLog(event));
    const unMotion = bridge?.onMotion(addLog);

    // ── Toast ──
    let toastId = 0;
    let toastTimers: ReturnType<typeof setTimeout>[] = [];
    const say = (text: string, warn = false) => {
      for (const t of toastTimers) clearTimeout(t);
      const id = ++toastId;
      setToast({ id, text, warn, leaving: false });
      toastTimers = [
        setTimeout(() => setToast((t) => (t && t.id === id ? { ...t, leaving: true } : t)), TOAST_MS),
        setTimeout(() => setToast((t) => (t && t.id === id ? null : t)), TOAST_MS + FADE_MS),
      ];
    };
    const unNotice = bridge?.onNotice(({ text, warn }) => say(text, warn));
    const unRefused = world.controls.onRefused((text) => say(text, true));
    const unJob = job.onEvent((event) => {
      if (event.type === "found") say(`Fault found · ${event.state.found.length}/${event.state.faults.length}`);
      addLog({ type: event.type, ...("partId" in event && event.partId ? { partId: event.partId } : {}), ...("item" in event ? { item: event.item } : {}) });
    });

    // ── The technician's hands: the mouse in mouse-look (and keys) ──
    // A click: with empty hands, take what is looked at (a spare, a part off the car, a part put down); with
    // something in hand, fit it to the empty place looked at, or else let it go (it falls, flung by the head's
    // movement). A right-click (or G) throws it.
    const act = (thrown = false) => {
      const snap = job.snapshot();
      const hit = world.gaze();
      if (snap.held) {
        // the scrap bin (broken parts only), or the spare's own empty place on the shelf or in the stand
        if (!thrown && hit && (hit.bin || hit.homeOf)) {
          if (hit.distance > ARM_REACH) return say("Step closer to reach it.", true);
          if (hit.bin) {
            const result = job.bin();
            return result.ok ? say(result.complete ? "Job complete" : `In the bin · ${heldLabel(result.item)}`) : say(result.reason, true);
          }
          const result = job.putBack(hit.homeOf!);
          return result.ok ? say(result.complete ? "Job complete" : `Put back · ${heldLabel(result.item)}`) : say(result.reason, true);
        }
        const place = hit && !hit.itemId && hit.partId && isCandidate(hit.partId) ? hit.partId : null;
        if (!thrown && place && placeOf(snap, place).holds === "nothing") {
          if (hit!.distance > ARM_REACH) return say("Step closer to reach it.", true);
          const result = job.install(place);
          if (!result.ok) return say(result.reason, true);
          const name = getPart(place).name;
          return say(result.complete ? "Job complete" : result.fixedNow ? `Fixed · ${name}` : `Fitted · ${name}`);
        }
        // let go with a flick of the head counts as a throw too (it flies)
        const flung = thrown || world.handFlung();
        if (thrown) world.throwNext();
        job.drop(flung);
        return;
      }
      if (thrown || !hit) return;
      const target = hit.itemId ?? hit.stockId ?? hit.partId;
      if (!target) return;
      if (hit.distance > ARM_REACH) return say("Step closer to reach it.", true);
      const result = job.pick(target);
      if (!result.ok) return say(result.reason, true);
      say(`In hand · ${heldLabel(result.item)}`);
    };

    const view = world.renderer.domElement.parentElement ?? world.renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      // the click that starts mouse-look only starts it
      if (!world.controls.mouseLook) return;
      if (e.button === 0) act(false);
      else if (e.button === 2) act(true);
    };
    const onContextMenu = (e: Event) => e.preventDefault();
    view.addEventListener("pointerdown", onPointerDown);
    view.addEventListener("contextmenu", onContextMenu);

    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      switch (e.code) {
        case "KeyL":
          setShowLog((v) => !v);
          break;
        case "KeyF": // the click, from the keyboard
        case "KeyP":
        case "KeyI":
          act(false);
          break;
        case "KeyG":
          act(true);
          break;
      }
    };
    window.addEventListener("keydown", onKey);

    const unReset = job.onEvent((event) => {
      if (event.type !== "reset") return;
      perception.core.reset();
      found.reset();
      setLog([]);
      say("Job reset.");
    });

    return () => {
      window.removeEventListener("keydown", onKey);
      view.removeEventListener("pointerdown", onPointerDown);
      view.removeEventListener("contextmenu", onContextMenu);
      unRefused();
      unNotice?.();
      unMotion?.();
      unJob();
      for (const t of toastTimers) clearTimeout(t);
      unReset();
      unEvents();
      unUpdate();
      unFound();
      unGuide?.();
      bridge?.detach();
      unOverlay();
      unHighlight();
      perception.dispose();
    };
  }, [world, job, bridge]);

  return (
    <div className="hud">
      <div className="hud-art" aria-hidden="true">
        <div className="hud-vignette" />
        <i className="hud-corner tl" />
        <i className="hud-corner tr" />
        <i className="hud-corner bl" />
        <i className="hud-corner br" />
        <img className="hud-logo" src={logoUrl} alt="" />

        <div className="hud-stack">
          <Toast toast={toast} />
        </div>

        {showLog && (
          <ol className="hud-log">
            {log.map((e, i) => (
              <li key={i}>{JSON.stringify({ ...e, at: undefined })}</li>
            ))}
            {log.length === 0 && <li>no events yet</li>}
          </ol>
        )}

        <div className="hud-dynamic" ref={dynamicRef} />
        <Hint mouseLook={mouseLook} />
      </div>
      <CreditsButton onClick={() => setCreditsOpen(true)} />
      <EndScreen job={state} onRestart={() => job.reset()} onCredits={() => setCreditsOpen(true)} />
      <CreditsOverlay open={creditsOpen} onClose={closeCredits} />
      {/* Top right: the guide (children: voice/Dock.tsx), and the job card under it. */}
      <div className="hud-right">
        {children}
        <JobCard job={state} />
      </div>
    </div>
  );
}

function Hint({ mouseLook }: { mouseLook: boolean }) {
  // The keys that always work; the hands' keys (P, I) are prompted on the thing in focus.
  const keys: [key: string, what: string][] = [
    ["WASD", "walk"],
    mouseLook ? ["Esc", "free mouse"] : ["Click", "mouse-look"],
    ["←→↑↓", "look"],
    ["Space", "jump"],
    ["Shift", "crouch on/off"],
    ["E", "lean in"],
    ["T", "mic"],
    ["L", "log"],
  ];
  return (
    <p className="hud-hint">
      {keys.map(([k, what], i) => (
        <span key={k}>
          {i > 0 && " · "}
          <kbd>{k}</kbd> {what}
        </span>
      ))}
    </p>
  );
}
