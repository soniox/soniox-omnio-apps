import { LoaderCircle } from "lucide-react";
import type { FormEvent } from "react";
import { PolicyCard } from "./policy-card.tsx";

export interface Identity {
  policy_number: string;
  full_name: string;
  date_of_birth: string;
  /** The check is running. */
  checking: boolean;
  /** Why the last check failed. */
  error: string | null;
}

export const NO_IDENTITY: Identity = { policy_number: "", full_name: "", date_of_birth: "", checking: false, error: null };

/**
 * Before the claim form: who's filing, by name, date of birth and policy number. On
 * a call the assistant fills these in as she checks them; on your own you type
 * them and continue.
 */
export function Verify({
  identity,
  onChange,
  onSubmit,
}: {
  identity: Identity;
  onChange: (next: Partial<Pick<Identity, "policy_number" | "full_name" | "date_of_birth">>) => void;
  onSubmit: () => void;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  const ready = identity.policy_number.trim() !== "" && identity.full_name.trim() !== "" && identity.date_of_birth !== "";

  return (
    <section className="verify">
      <div className="verify-intro">
        <h1 className="verify-title">First, let's find your policy.</h1>
        <p className="verify-lead">Your name, date of birth and policy number. We match them to the policy on file.</p>
        <PolicyCard
          className="verify-policy"
          number={identity.policy_number}
          name={identity.full_name}
          born={identity.date_of_birth}
          checking={identity.checking}
        />
      </div>
      <form className="verify-card" onSubmit={submit}>
        <div className="verify-fields">
          <div className="field field--boxed">
            <label className="field-label" htmlFor="verify-name">
              Full name
            </label>
            <input
              id="verify-name"
              className="control"
              value={identity.full_name}
              placeholder="As on your policy"
              autoComplete="off"
              spellCheck={false}
              disabled={identity.checking}
              onChange={(e) => onChange({ full_name: e.target.value })}
            />
          </div>
          <div className="field field--boxed">
            <label className="field-label" htmlFor="verify-dob">
              Date of birth
            </label>
            <input
              id="verify-dob"
              type="date"
              className="control"
              value={identity.date_of_birth}
              disabled={identity.checking}
              onChange={(e) => onChange({ date_of_birth: e.target.value })}
            />
          </div>
          <div className="field field--boxed">
            <label className="field-label" htmlFor="verify-policy">
              Policy number
            </label>
            <input
              id="verify-policy"
              className="control mono"
              value={identity.policy_number}
              placeholder="Like SI4827193"
              autoComplete="off"
              spellCheck={false}
              disabled={identity.checking}
              onChange={(e) => onChange({ policy_number: e.target.value })}
            />
          </div>
        </div>
        {identity.error && (
          <p className="verify-error" role="alert">
            {identity.error}
          </p>
        )}
        <button type="submit" className="button button--primary verify-go" disabled={!ready || identity.checking}>
          {identity.checking ? (
            <>
              <LoaderCircle className="spin" aria-hidden /> Checking…
            </>
          ) : (
            "Continue"
          )}
        </button>
      </form>
    </section>
  );
}

