// The HUD's small React panels: the job card (top right, under the guide), the toast, the
// end screen, and the asset credits. They change when the job changes, never per frame.
import { useEffect } from "react";
import { duration, type JobState } from "../../shared/job.ts";
import { CREDIT_GROUPS } from "./credits.ts";
import { cardRows, cleanupCount } from "./logic.ts";

export type ToastState = { id: number; text: string; warn: boolean; leaving: boolean };

export function JobCard({ job }: { job: JobState }) {
  const cleanup = cleanupCount(job);
  return (
    <div className="hud-card hud-job">
      <div className="hud-job-head">Job card · customer's complaints</div>
      {cardRows(job).map((row) => (
        <div key={row.complaint} className="hud-job-row">
          <span className="hud-job-part">
            “{row.complaint}”{row.part && <span className="hud-job-where"> · {row.part}</span>}
          </span>
          <span className="hud-chip" data-status={row.status}>
            {row.status}
          </span>
        </div>
      ))}
      {/* the broken parts to bin and anything lying about: the job is not done until they are cleared away */}
      {cleanup && (
        <div className="hud-job-row is-cleanup">
          <span className="hud-job-part">Clean up</span>
          <span className="hud-chip" data-status="cleanup">
            {cleanup}
          </span>
        </div>
      )}
    </div>
  );
}

export function Toast({ toast }: { toast: ToastState | null }) {
  if (!toast) return null;
  return <div className={`hud-toast${toast.warn ? " warn" : ""}${toast.leaving ? " leaving" : ""}`}>{toast.text}</div>;
}

/** The job is done: every fault fixed. */
export function EndScreen({ job, onRestart, onCredits }: { job: JobState; onRestart: () => void; onCredits: () => void }) {
  const done = job.finishedAt !== null;
  // Mouse-look holds the pointer; the end screen's buttons need it back.
  useEffect(() => {
    if (done && document.pointerLockElement) document.exitPointerLock();
  }, [done]);
  if (job.finishedAt === null) return null;
  return (
    <div className="hud-end" role="dialog" aria-label="Job complete">
      <section className="hud-card hud-job hud-end-card">
        <div className="hud-job-head">Job complete</div>
        <div className="hud-job-row">
          <span>All {job.faults.length} faults found and fixed.</span>
          <span className="hud-chip" data-status="fixed">
            done
          </span>
        </div>
        <div className="hud-job-row">
          <span>Time taken</span>
          <span className="hud-end-time">{duration(job.finishedAt - job.startedAt)}</span>
        </div>
        <div className="hud-job-row hud-end-actions">
          <button type="button" className="hud-end-button" onClick={onRestart}>
            Start again
          </button>
          <button type="button" className="hud-end-button is-quiet" onClick={onCredits}>
            Credits
          </button>
        </div>
      </section>
    </div>
  );
}

/** The small "Credits" button in the HUD's bottom-left corner, on the corner mark's diagonal. */
export function CreditsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="hud-credits-button"
      onClick={(e) => {
        e.currentTarget.blur(); // keys go back to walking
        onClick();
      }}
    >
      Credits
    </button>
  );
}

/** Every asset credit with its links (credits.ts, as CREDITS.md). Esc or Close shuts it. */
export function CreditsOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="hud-credits" role="dialog" aria-label="Credits" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="hud-credits-card">
        <div className="hud-credits-head">
          <span className="hud-credits-title">Credits</span>
          <button type="button" className="hud-credits-close" onClick={onClose} aria-label="Close credits">
            Close
          </button>
        </div>
        {CREDIT_GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="hud-credits-group">{group.title}</h3>
            <ul className="hud-credits-list">
              {group.items.map((c) => (
                <li key={c.url}>
                  <span className="hud-credits-what">{c.what}</span>{" "}
                  <a href={c.url} target="_blank" rel="noreferrer">
                    “{c.title}”
                  </a>{" "}
                  by {c.author} ·{" "}
                  {c.licenceUrl ? (
                    <a href={c.licenceUrl} target="_blank" rel="noreferrer">
                      {c.licence}
                    </a>
                  ) : (
                    c.licence
                  )}
                  {c.note && <div className="hud-credits-note">{c.note}</div>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
