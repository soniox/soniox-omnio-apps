import { ArrowRight, Headset, User } from "lucide-react";
import type { CallStatus } from "./call-bar.tsx";
import { PolicyCard } from "./policy-card.tsx";

/** What the vignette shows: a sentence someone says, and the claim fields it becomes. */
const SAID = "“Someone rear-ended me at a red light on Colorado Boulevard, around four.”";
const BECOMES = [
  { label: "Where", value: "Colorado Blvd, Pasadena" },
  { label: "When", value: "Today, 4:00 PM" },
  { label: "Damage", value: "Rear" },
  { label: "Fault", value: "The other driver" },
];

/**
 * The start: one way in, a call with the assistant (the form fills in as you
 * talk). Beside it, a short loop of what the assistant does: a sentence
 * turning into a claim.
 */
export function Home({
  status,
  canContinue,
  onCall,
}: {
  status: CallStatus;
  /** An earlier call of this conversation can be picked up. */
  canContinue: boolean;
  onCall: () => void;
}) {
  return (
    <section className="home">
      <div className="home-copy">
        <span className="home-eyebrow">
          <i aria-hidden /> Claims line open 24/7
        </span>
        <h1 className="home-title">{canContinue ? "Let's finish your claim." : "Tell us what happened. We'll write it down."}</h1>
        <p className="home-lead">
          {canContinue
            ? "Everything you said is saved. The assistant picks up right where you left off."
            : "Talk it through with our assistant. Your claim fills in as you speak, and you only answer what's missing."}
        </p>
        <button type="button" className="home-main" onClick={onCall}>
          <span className="home-main-icon" aria-hidden>
            <Headset />
          </span>
          {canContinue ? "Continue with assistant" : "File the claim today"}
          <ArrowRight className="home-main-arrow" aria-hidden />
        </button>
        {status === "error" && (
          <p className="home-error">The call didn't connect. Check that the browser can use your microphone, then try again.</p>
        )}
      </div>

      <figure className="vignette" aria-hidden>
        <div className="vignette-card">
          <PolicyCard number="SI5520417" name="John Doe" born="1985-04-03" />
        </div>
        <div className="vignette-said">
          <span className="vignette-avatar">
            <User />
          </span>
          <p>{SAID}</p>
        </div>
        <div className="vignette-form">
          {BECOMES.map((field, i) => (
            <div key={field.label} className="vignette-field" style={{ ["--i" as string]: i }}>
              <span>{field.label}</span>
              <strong>{field.value}</strong>
            </div>
          ))}
        </div>
      </figure>
    </section>
  );
}
