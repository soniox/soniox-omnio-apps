import { CircleCheck } from "lucide-react";
import { useId, useState } from "react";
import type { Customer, Offer } from "../../shared/cars.ts";
import type { LoanPlan } from "../../shared/financing.ts";
import type { DetailField } from "../lib/deal.ts";
import { carName, money } from "../lib/format.ts";
import { OFFER_PHOTO } from "../lib/view-transition.ts";

const FIELDS = [
  { key: "name", label: "Full name", type: "text", autoComplete: "name" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function problem(field: DetailField, value: string) {
  const text = value.trim();
  if (!text) {
    return field === "name" ? "Enter your full name" : "Enter your email";
  }
  if (field === "email" && !EMAIL.test(text)) {
    return "Enter a full email address, like alex@example.com";
  }

  return null;
}

export function ContactPanel({
  offer,
  financing,
  customer,
  heard,
  onType,
  onTyped,
}: {
  offer: Offer;
  financing?: LoanPlan;
  customer: Customer;
  heard: Customer;
  onType: (field: DetailField, value: string) => void;
  onTyped: (field: DetailField, value: string) => void;
}) {
  const id = useId();
  const [visited, setVisited] = useState<Set<DetailField>>(new Set());

  return (
    <div className="deal">
      <section className="agreed" aria-label="Agreed deal">
        {offer.car.photo && (
          <img
            src={offer.car.photo}
            alt=""
            style={{ viewTransitionName: OFFER_PHOTO }}
          />
        )}
        <div>
          <strong>{carName(offer.car)}</strong>
          <span>
            <CircleCheck size={16} aria-hidden /> Agreed at {money(offer.total)}{" "}
            {financing
              ? `, ${money(financing.monthlyPayment)} a month for ${financing.termMonths} months`
              : "out the door"}
          </span>
        </div>
      </section>

      <form
        className="details"
        aria-labelledby={`${id}-heading`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
        }}
      >
        <h3 id={`${id}-heading`}>Your details</h3>
        {FIELDS.map((field) => {
          const value = customer[field.key] ?? "";
          const said = heard[field.key];
          const error =
            visited.has(field.key) || said !== undefined
              ? problem(field.key, value)
              : null;
          const input = `${id}-${field.key}`;

          return (
            <div key={field.key} className="field">
              <label htmlFor={input}>{field.label}</label>
              <div className="field-line">
                <input
                  id={input}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  autoCapitalize={field.key === "name" ? "words" : "none"}
                  spellCheck={false}
                  enterKeyHint="done"
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${input}-error` : undefined}
                  value={value}
                  onChange={(e) => onType(field.key, e.target.value)}
                  onBlur={() => {
                    setVisited((v) =>
                      v.has(field.key) ? v : new Set(v).add(field.key),
                    );
                    if (
                      value.trim() !== (said ?? "") &&
                      !problem(field.key, value)
                    ) {
                      onTyped(field.key, value.trim());
                    }
                  }}
                />
                {said && <span className="field-flash" key={said} />}
              </div>
              {error && (
                <p className="field-error" id={`${input}-error`}>
                  {error}
                </p>
              )}
            </div>
          );
        })}
        <p className="details-hint">
          Both are needed for your offer. Not right? Fix it here, or spell it
          out for Jenna.
        </p>
      </form>
    </div>
  );
}
