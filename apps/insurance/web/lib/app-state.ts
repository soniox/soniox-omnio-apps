// What the assistant sees of the tablet, as the app's state (`useConversationAppState` in
// web/index.tsx): `screen`, `form` and `focus`. Each says how that thing is now;
// the assistant reads the latest of each at its next turn, and a change never
// makes it speak.
import { enabled, enabledFields, fieldById, filled, isEmpty, neededByStep, STEPS, type StepId, stepOf, visible } from "../../shared/form.ts";
import type { Identity } from "../verify.tsx";
import type { FormState } from "./form-store.ts";
import type { Layout } from "./saved.ts";

const stepNumber = (id: StepId) => STEPS.find((s) => s.id === id)?.number ?? 1;

const typed = (label: string, value: string) => (value ? `${label} "${value}"` : `${label} empty`);

/** What is on screen: the start screen, the verification screen with what's in it, or the claim form and its open step. */
export function screenState(layout: Layout, step: StepId, form: FormState, identity: Identity): string {
  if (form.claim) {
    return `The claim is filed, under code ${form.claim}. Its confirmation is on screen.`;
  }
  if (layout === "verify") {
    const boxes = [typed("policy number", identity.policy_number), typed("full name", identity.full_name), typed("date of birth", identity.date_of_birth)];
    const check = identity.checking
      ? " They are being checked against the policy on file."
      : identity.error
        ? ` The last check failed: ${identity.error}`
        : "";

    return `The verification screen, before the claim form. In its boxes: ${boxes.join(", ")}.${check}`;
  }
  if (layout === "claim") {
    const open = STEPS.find((s) => s.id === step);

    return `The claim form, with step ${open?.number}, ${open?.title}, open.`;
  }

  return "The start screen: file a claim together with the assistant, or by yourself.";
}

/** The claim form, once the caller is verified (before that there is none). JSON. */
export function formState(form: FormState): Record<string, unknown> | null {
  const { values, invalid, source, locked, confirmed } = form;
  if (locked.length === 0) {
    return null;
  }

  return {
    filled: filled(values),
    // Not to be overwritten unless they ask.
    typed_by_hand: Object.keys(source).filter((id) => source[id] === "hand" && !isEmpty(values[id])),
    invalid,
    still_needed: neededByStep(values, invalid),
    // Asked once on their step; left empty if they don't know.
    optional_empty: Object.fromEntries(
      STEPS.map((s) => [
        s.id,
        s.sections
          .flatMap((section) => section.fields)
          // Unticked boxes that turn other fields on count as open; fields still behind one don't.
          .filter((f) => !f.required && visible(f, values) && enabled(f, values) && isEmpty(values[f.id]))
          .filter((f) => f.kind !== "check" || enabledFields(f.id).length > 0)
          .map((f) => f.id),
      ]),
    ),
    confirmed_steps: confirmed.map(stepNumber),
    locked,
  };
}

/** The field with the cursor ("this one"), or null for none. */
export function focusState(form: FormState): string | null {
  const field = form.focused ? fieldById(form.focused) : undefined;
  if (!field) {
    return null;
  }
  const step = stepOf(field.id);

  return `The cursor is in ${field.label} (${field.id}${step ? `, step ${step.number}` : ""}).`;
}
