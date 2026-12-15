// The loading screen over the view while the garage's assets load (world/loading.ts
// tracks them), then while the first frames are drawn (the shaders compile on the
// first one, a stall the screen hides). It fades out once the world is drawing.
// Soni's Garage's logo breathes (scales up and down) while it waits.
import { useEffect, useState } from "react";
import logoUrl from "./assets/sonis-garage-logo.svg";
import { loadProgress, onLoadProgress } from "./world/loading.ts";
import type { World } from "./world/world.ts";

/** Frames drawn before the screen lifts: the first compiles every shader. */
const SETTLE_FRAMES = 3;

export function LoadingScreen({ world, error }: { world: World | null; error: string | null }) {
  const [progress, setProgress] = useState(loadProgress);
  const [drawing, setDrawing] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => onLoadProgress(setProgress), []);

  // Removed after the fade (0.5 s in the CSS), also if no transitionend comes (a hidden tab).
  useEffect(() => {
    if (!drawing) return;
    const timer = setTimeout(() => setGone(true), 700);
    return () => clearTimeout(timer);
  }, [drawing]);

  useEffect(() => {
    if (!world) return setDrawing(false);
    let frames = 0;
    const off = world.onFrame(() => {
      if (++frames < SETTLE_FRAMES) return;
      off();
      setDrawing(true);
    });
    return off;
  }, [world]);

  if (gone) return null;
  const pct = Math.round(progress * 100);
  const status = error ? "The garage could not be loaded." : progress < 1 ? "Loading the garage" : "Putting on the glasses";
  return (
    <div
      className={`sg-loading${drawing ? " done" : ""}`}
      role="status"
      aria-live="polite"
      aria-busy={!drawing}
    >
      <div className="sg-loading-card">
        <img className="sg-loading-logo" src={logoUrl} alt="Soni's Garage" />
        <div className={`sg-loading-status${error ? " error" : ""}`}>{status}</div>
        {error ? (
          <div className="sg-loading-detail">
            {error} ·{" "}
            <button type="button" className="sg-loading-retry" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        ) : (
          <>
            <div className="sg-loading-bar" aria-hidden="true">
              <div className="sg-loading-fill" style={{ transform: `scaleX(${progress})` }} />
            </div>
            <div className="sg-loading-pct">{pct}%</div>
          </>
        )}
      </div>
    </div>
  );
}
