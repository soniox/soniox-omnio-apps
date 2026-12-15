import type React from "react";
import { Check, CircleCheckBig } from "lucide-react";
import { useEffect, useRef } from "react";
import { filled, isEmpty, neededByStep, STEPS, type StepId, type Value, visible } from "../shared/form.ts";
import logoUrl from "./assets/insuriox-logo-white.svg";
import { StepFields } from "./form-view.tsx";
import type { FormState, FormStore } from "./lib/form-store.ts";

const shown = (value: Value) => (Array.isArray(value) ? value.join(", ") : value === true ? "Yes" : String(value));

/** A closed step's one-line summary: the first few things filled in. */
function summary(stepId: StepId, state: FormState): string {
  const step = STEPS.find((s) => s.id === stepId)!;
  const values = filled(state.values);
  if (stepId === "agreement") {
    const ticked = ["declaration", "consent_processing"].filter((id) => values[id] === true).length;
    return ticked === 2 ? "Agreed" : "Not agreed yet";
  }
  const parts = step.sections
    .flatMap((s) => s.fields)
    .filter((f) => f.kind !== "check" && f.kind !== "longtext" && visible(f, state.values) && !isEmpty(values[f.id]))
    .slice(0, 4)
    .map((f) => shown(values[f.id] as Value));
  return parts.length ? parts.join(" · ") : "Nothing filled in yet";
}

/**
 * The claim form as an accordion of side-by-side panels: one step open at a
 * time, taking the width and scrolling inside; the others closed to a narrow
 * strip with their number and how many of their answers are in (3/8). Opening
 * the next step slides the form on like a page.
 */
export function ClaimAccordion({
  state,
  store,
  step,
  onStep,
  onConfirm,
  onSubmit,
}: {
  state: FormState;
  store: FormStore;
  step: StepId;
  onStep: (step: StepId) => void;
  /** "Confirm and continue": the caller says this step is right; the next one opens. */
  onConfirm: (step: StepId) => void;
  onSubmit: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  // A new step starts at its top.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [step]);

  if (state.claim) {
    return <Filed claim={state.claim} name={String(state.values.full_name ?? "")} />;
  }

  const needed = neededByStep(state.values, state.invalid);
  const required = STEPS.map((s) => s.sections.flatMap((x) => x.fields).filter((f) => f.required && visible(f, state.values)).length);

  const totalRequired = required.reduce((a, b) => a + b, 0);
  const totalAnswered = STEPS.reduce((sum, s, i) => sum + Math.max(0, required[i] - needed[s.id].length), 0);

  return (
    <section className="claim" aria-labelledby="claim-title">
      <header className="claim-top">
        <div>
          <span className="claim-kicker">New claim</span>
          <h1 className="claim-title" id="claim-title">
            Car accident insurance claim
          </h1>
        </div>
        <div className="claim-progress" aria-label={`${totalAnswered} of ${totalRequired} required answers in`}>
          <span>
            <strong>{totalAnswered}</strong> of {totalRequired} answers
          </span>
          <span className="claim-progress-bar" aria-hidden>
            <i style={{ width: `${totalRequired ? (100 * totalAnswered) / totalRequired : 0}%` }} />
          </span>
        </div>
      </header>
      <ol className="acc">
        {STEPS.map((s, i) => {
          const open = s.id === step;
          const missing = needed[s.id].length;
          const answered = Math.max(0, required[i] - missing);
          const complete = missing === 0;
          // Green with a check only once the caller has said the step is right.
          const confirmed = state.confirmed.includes(s.id);
          const reachable = store.reachable(s.id);
          const next = STEPS[i + 1];
          const previous = STEPS[i - 1];
          const counter = (
            <span className={confirmed ? "acc-count is-done" : "acc-count"}>
              {answered}/{required[i]}
            </span>
          );
          const badge = (
            <Ring done={answered} total={required[i]} active={open} confirmed={confirmed}>
              {confirmed ? <Check size={18} strokeWidth={3} /> : s.number}
            </Ring>
          );
          return (
            <li key={s.id} className={`acc-item${open ? " is-open" : ""}${confirmed ? " is-done" : ""}`}>
              {open ? (
                <form
                  className="acc-panel"
                  id={`step-${s.id}`}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (next) onConfirm(s.id);
                    else onSubmit();
                  }}
                >
                  <header className="acc-head">
                    {badge}
                    <h2 className="acc-title">{s.title}</h2>
                    {counter}
                  </header>
                  <div className="acc-scroll" ref={body}>
                    <StepFields step={s} state={state} store={store} />
                  </div>
                  <footer className="acc-foot">
                    <span className="acc-left">
                      {!complete
                        ? `${missing} required ${missing === 1 ? "answer" : "answers"} left here`
                        : confirmed
                          ? "Confirmed."
                          : next
                            ? "Check everything here, then confirm."
                            : "Everything is filled in."}
                    </span>
                    {previous && (
                      <button type="button" className="button" onClick={() => onStep(previous.id)}>
                        Back
                      </button>
                    )}
                    <button type="submit" className="button button--primary" disabled={!complete}>
                      {next ? "Confirm and continue" : "File the claim"}
                    </button>
                  </footer>
                </form>
              ) : (
                <button
                  type="button"
                  className="acc-strip"
                  aria-expanded={false}
                  aria-label={`Step ${s.number}, ${s.title}: ${answered} of ${required[i]} answered${confirmed ? ", confirmed" : ""}`}
                  title={reachable ? `${s.title}: ${summary(s.id, state)}` : `${s.title}: confirm the steps before it first`}
                  disabled={!reachable}
                  onClick={() => onStep(s.id)}
                >
                  {badge}
                  {counter}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** A step's number inside a ring that fills as its required answers come in. */
function Ring({
  done,
  total,
  active,
  confirmed,
  children,
}: {
  done: number;
  total: number;
  active: boolean;
  confirmed: boolean;
  children: React.ReactNode;
}) {
  const R = 21;
  const C = 2 * Math.PI * R;
  const share = total ? Math.min(1, done / total) : 1;
  return (
    <span className={`acc-ring${active ? " is-active" : ""}${share === 1 ? " is-full" : ""}${confirmed ? " is-done" : ""}`} aria-hidden>
      <svg viewBox="0 0 48 48" width="48" height="48">
        <circle cx="24" cy="24" r={R} className="acc-ring-track" />
        <circle cx="24" cy="24" r={R} className="acc-ring-fill" strokeDasharray={C} strokeDashoffset={C * (1 - share)} />
      </svg>
      <span className="acc-ring-num">{children}</span>
    </span>
  );
}

function Filed({ claim, name }: { claim: string; name: string }) {
  const first = name.trim().split(/\s+/)[0];
  const filedAt = new Date().toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit" });
  return (
    <section className="filed" aria-live="polite">
      <div className="filed-copy">
        <span className="filed-badge" aria-hidden>
          <CircleCheckBig />
        </span>
        <h1>{first ? `You're all set, ${first}.` : "You're all set."}</h1>
        <p className="filed-lead">Your claim is filed. Keep the code: it's how you check where your claim stands.</p>
      </div>

      <div className="filed-ticket">
        <div className="filed-ticket-main">
          <img className="filed-ticket-logo" src={logoUrl} alt="Insuriox" />
          <span>Claim code</span>
          <strong className="filed-code">{claim}</strong>
        </div>
        <div className="filed-ticket-stub">
          <span>Filed</span>
          <strong>{filedAt}</strong>
        </div>
      </div>

      <ol className="filed-next">
        <li className="is-now">
          <strong>Within one business day</strong>
          <span>An adjuster calls you to talk through the damage.</span>
        </li>
        <li>
          <strong>Inspection</strong>
          <span>We arrange a look at your car at a shop near you.</span>
        </li>
        <li>
          <strong>Repair and payment</strong>
          <span>Call us with your code any time to hear where it stands.</span>
        </li>
      </ol>
    </section>
  );
}
