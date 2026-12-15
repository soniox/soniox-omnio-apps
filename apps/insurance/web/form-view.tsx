import { ChevronDown, Lock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  enabled,
  type Field,
  isEmpty,
  type Step,
  stillNeeded,
  type Value,
  visible,
} from "../shared/form.ts";
import { CarDiagram } from "./car-diagram.tsx";
import type { FormState, FormStore } from "./lib/form-store.ts";

const SPOTLIGHT_MS = 6_000;
const MONO = new Set(["policy", "plate", "vin"]);
const NATIVE: Partial<Record<Field["kind"], string>> = {
  date: "date",
  time: "time",
  email: "email",
  phone: "tel",
};


function Input({
  field,
  value,
  store,
  locked,
}: {
  field: Field;
  value: Value | undefined;
  store: FormStore;
  locked: boolean;
}) {
  const common = {
    id: field.id,
    disabled: locked,
    onFocus: () => store.focus(field.id),
    onBlur: () => store.commitHand(field.id),
  };
  const pick = (next: Value) => {
    store.setByHand(field.id, next);
    store.commitHand(field.id);
  };
  switch (field.kind) {
    case "longtext":
      return (
        <textarea
          {...common}
          className="control"
          rows={4}
          value={String(value ?? "")}
          onChange={(e) => store.setByHand(field.id, e.target.value)}
        />
      );
    case "select":
      return (
        <select
          {...common}
          className="control"
          value={String(value ?? "")}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Choose…</option>
          {field.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    case "yesno":
      return (
        <div
          className="yesno"
          role="radiogroup"
          aria-labelledby={`${field.id}-label`}
        >
          {["yes", "no"].map((answer) => (
            <label key={answer} className="yesno-option">
              <input
                type="radio"
                name={field.id}
                id={answer === "yes" ? field.id : undefined}
                checked={value === answer}
                onFocus={common.onFocus}
                onChange={() => pick(answer)}
              />
              {answer === "yes" ? "Yes" : "No"}
            </label>
          ))}
        </div>
      );
    case "multi": {
      const selected = Array.isArray(value) ? value : [];

      return (
        <CarDiagram
          selected={selected}
          onToggle={(zone) => {
            store.focus(field.id);
            pick(
              selected.includes(zone)
                ? selected.filter((z) => z !== zone)
                : [...selected, zone],
            );
          }}
        />
      );
    }
    case "check":
      return (
        <input
          {...common}
          type="checkbox"
          className="checkbox"
          checked={value === true}
          onChange={(e) => pick(e.target.checked)}
        />
      );
    default:
      return (
        <input
          {...common}
          type={NATIVE[field.kind] ?? "text"}
          className={MONO.has(field.kind) ? "control mono" : "control"}
          value={String(value ?? "")}
          placeholder={field.hint}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => store.setByHand(field.id, e.target.value)}
        />
      );
  }
}

export function FieldRow({
  field,
  state,
  store,
  spot,
}: {
  field: Field;
  state: FormState;
  store: FormStore;
  spot: boolean;
}) {
  const flash = state.flashes[field.id];
  // Behind an unticked checkbox: greyed out, can't be filled.
  const off = !enabled(field, state.values);
  const classes = [
    "field",
    `field--${field.kind}`,
    // The label sits inside the box with the input, except where the control is its own box.
    field.kind === "check" || field.kind === "multi" ? "" : "field--boxed",
    state.source[field.id] === "agent" && !isEmpty(state.values[field.id])
      ? "field--agent"
      : "",
    state.invalid[field.id] ? "field--invalid" : "",
    spot ? "field--spot" : "",
    state.locked.includes(field.id) ? "field--locked" : "",
    off ? "field--off" : "",
  ].filter(Boolean);

  return (
    <div className={classes.join(" ")} data-field={field.id}>
      <label
        className="field-label"
        id={`${field.id}-label`}
        htmlFor={field.id}
      >
        {field.label}
        {field.required && <span className="field-required"> *</span>}
        {state.locked.includes(field.id) && <Lock className="field-lock" aria-label="On file from your policy" />}
      </label>
      <div className="field-control">
        {flash !== undefined && (
          <span key={flash} className="field-marker" aria-hidden />
        )}
        <Input field={field} value={state.values[field.id]} store={store} locked={state.locked.includes(field.id) || off} />
      </div>
      {state.invalid[field.id] && (
        <p className="field-error">{state.invalid[field.id]}</p>
      )}
    </div>
  );
}

const shownValue = (value: Value) => {
  if (Array.isArray(value)) return value.join(", ");
  if (value === true) return "Yes";
  const text = String(value);
  // A date reads as "Nov 22", not "2026-11-22".
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return new Date(`${text}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return text;
};

/**
 * One step of the claim form: its sections, each a fold of its own (only the
 * first starts open). A header click opens or closes just that one, so several
 * can be open; when the form moves on to another section (the assistant fills
 * or points at a field there, or the caller moves into it), that one opens and
 * the others fold. A
 * folded section opens by itself when the assistant fills or points at one of
 * its fields, so nothing she does happens out of sight.
 */
export function StepFields({ step, state, store }: { step: Step; state: FormState; store: FormStore }) {
  const [spot, setSpot] = useState<Set<string>>(() => new Set());
  // Only the first section starts open; the rest fold away until they're needed.
  const [folded, setFolded] = useState<Set<string>>(() => new Set(step.sections.slice(1).map((sec) => sec.id)));
  const sectionOf = (fieldId: string) => step.sections.find((sec) => sec.fields.some((f) => f.id === fieldId))?.id;
  /** The form moves on to these sections: they open, and the ones before fold away. */
  const switchTo = (ids: (string | undefined)[]) => {
    const open = new Set(ids.filter((id): id is string => Boolean(id)));
    if (open.size === 0) return;
    setFolded((current) => {
      const next = new Set(step.sections.map((sec) => sec.id).filter((id) => !open.has(id)));
      return [...next].every((id) => current.has(id)) && next.size === current.size ? current : next;
    });
  };

  // The fields the assistant is asking about: their sections open (the rest
  // fold), they scroll into view and light up, and the first gets the cursor.
  useEffect(() => {
    if (!state.spotlight) {
      return;
    }
    const { ids } = state.spotlight;
    switchTo(ids.map(sectionOf));
    const frame = requestAnimationFrame(() => {
      const rows = ids.map((id) => document.querySelector(`[data-field="${id}"]`)).filter(Boolean) as HTMLElement[];
      rows[0]?.scrollIntoView({ behavior: "smooth", block: "center" });
      rows[0]?.querySelector<HTMLElement>("input, textarea, select, button")?.focus({ preventScroll: true });
    });
    setSpot(new Set(ids));
    const timer = setTimeout(() => setSpot(new Set()), SPOTLIGHT_MS);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [state.spotlight]);

  // What the assistant just filled opens its section(s), and the earlier ones fold.
  const seenFlashes = useRef(state.flashes);
  useEffect(() => {
    const before = seenFlashes.current;
    seenFlashes.current = state.flashes;
    const changed = Object.keys(state.flashes).filter((id) => state.flashes[id] !== before[id]);
    switchTo(changed.map(sectionOf));
  }, [state.flashes]);

  // Moving into a field of another section does the same.
  const lastSection = useRef<string | undefined>(undefined);
  useEffect(() => {
    const section = state.focused ? sectionOf(state.focused) : undefined;
    if (section && section !== lastSection.current && lastSection.current !== undefined) switchTo([section]);
    if (section) lastSection.current = section;
  }, [state.focused]);

  const needed = stillNeeded(state.values, state.invalid);

  return (
    <>
      {step.sections.map((section) => {
        // A section whose fields wait for a checkbox: the box sits in the header of its own section,
        // and while it's unticked the section stays shut, here and on later steps.
        const gate = section.fields.find((f) => f.enabledBy)?.enabledBy;
        const gateField = gate ? section.fields.find((f) => f.id === gate) : undefined;
        const off = Boolean(gate) && state.values[gate!] !== true;
        const fields = section.fields.filter((f) => visible(f, state.values) && f.id !== gate);
        const required = fields.filter((f) => f.required);
        const open = required.filter((f) => needed.includes(f.id)).length;
        const isFolded = folded.has(section.id) || off;
        const done = open === 0 && required.length > 0;
        const filledHere = fields.filter((f) => f.kind !== "check" && !isEmpty(state.values[f.id]));
        const toggleGate = (on: boolean) => {
          store.setByHand(gate!, on);
          store.commitHand(gate!);
          if (on) setFolded((current) => new Set([...current].filter((id) => id !== section.id)));
        };

        return (
          <fieldset key={section.id} className={["section", isFolded ? "is-folded" : "", off ? "is-off" : ""].filter(Boolean).join(" ")}>
            <legend className="sr-only">{section.title}</legend>
            <div className="section-bar">
              <button
                type="button"
                className="section-head"
                aria-expanded={!isFolded}
                disabled={off}
                onClick={() =>
                  setFolded((current) => {
                    const next = new Set(current);
                    if (next.has(section.id)) next.delete(section.id);
                    else next.add(section.id);
                    return next;
                  })
                }
              >
                <ChevronDown className="section-chevron" aria-hidden />
                <span className="section-title">{section.title}</span>
                {isFolded && !off && filledHere.length > 0 && (
                  <span className="section-summary">
                    {filledHere
                      .slice(0, 3)
                      .map((f) => shownValue(state.values[f.id] as Value))
                      .join(", ")}
                  </span>
                )}
                {off && !gateField ? (
                  <span className="section-off-note">Only when another driver was involved (step 1)</span>
                ) : (
                  !gateField && (
                    <span className={done ? "section-count is-done" : required.length === 0 ? "section-count is-optional" : "section-count"}>
                      {required.length === 0 ? "Optional" : done ? "Complete" : `${open} to go`}
                    </span>
                  )
                )}
              </button>
              {gateField && (
                <label className={spot.has(gateField.id) ? "section-gate is-spot" : "section-gate"} data-field={gateField.id}>
                  <input
                    type="checkbox"
                    id={gateField.id}
                    className="checkbox"
                    checked={state.values[gateField.id] === true}
                    onFocus={() => store.focus(gateField.id)}
                    onChange={(e) => toggleGate(e.target.checked)}
                  />
                  {gateField.label}
                </label>
              )}
            </div>
            {!isFolded && (
              <div className="section-fields">
                {fields.map((field) => (
                  <FieldRow key={field.id} field={field} state={state} store={store} spot={spot.has(field.id)} />
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
    </>
  );
}
