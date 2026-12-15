import {
  check,
  enabledFields,
  FIELDS,
  fieldById,
  isEmpty,
  mismatch,
  neededByStep,
  STEPS,
  type StepId,
  stepOf,
  type Value,
  type Values,
} from "../../shared/form.ts";
import { InteractionToolError } from "@soniox/client";

export type Source = "agent" | "hand";

const stepNumber = (step: StepId) => STEPS.find((s) => s.id === step)?.number ?? 0;

/** Checkboxes that turn other fields on (enabledBy). Ticking one isn't a change to its step's answers. */
const GATES = new Set(FIELDS.flatMap((f) => (f.enabledBy ? [f.enabledBy] : [])));

/** An unticked gate empties the fields it turned on. */
function closeGates(values: Values) {
  for (const gate of GATES) {
    if (values[gate] !== true) {
      for (const id of enabledFields(gate)) delete values[id];
    }
  }
}

export interface FormState {
  values: Values;
  invalid: Record<string, string>;
  source: Record<string, Source>;
  flashes: Record<string, number>;
  focused: string | null;
  /** Fields to bring into view and highlight: what the assistant is asking about. The first gets the cursor. */
  spotlight: { ids: string[]; at: number } | null;
  claim: string | null;
  /** On file from the verified policy (policy number, name, date of birth): nobody can change them. */
  locked: string[];
  /** Steps the caller has said are right. Changing anything on one takes its confirmation back. */
  confirmed: StepId[];
}

type Snapshot = Pick<FormState, "values" | "invalid" | "source">;

const UNDO_DEPTH = 20;

const sameValue = (a: Value | undefined, b: Value | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

export class FormStore {
  private state: FormState = {
    values: {},
    invalid: {},
    source: {},
    flashes: {},
    focused: null,
    spotlight: null,
    claim: null,
    locked: [],
    confirmed: [],
  };
  private readonly listeners = new Set<() => void>();
  private history: Snapshot[] = [];
  private flashCount = 0;

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  setByAgent(patch: Record<string, unknown>) {
    const saved: Record<string, Value> = {};
    const rejected: Record<string, string> = {};
    const notes: string[] = [];
    const values = { ...this.state.values };
    const invalid = { ...this.state.invalid };
    const source = { ...this.state.source };
    for (const [id, raw] of Object.entries(patch)) {
      const field = fieldById(id);
      if (!field) {
        rejected[id] = "No such field";
        continue;
      }
      if (this.state.locked.includes(id)) {
        rejected[id] = "On file from the verified policy; it can't be changed here";
        continue;
      }
      if (raw === null || raw === undefined || raw === "") {
        continue;
      }
      const result = check(field, raw as Value, new Date());
      if ("error" in result) {
        rejected[id] = result.error;
        continue;
      }
      if (this.state.source[id] === "hand" && !isEmpty(values[id])) {
        notes.push(`${id} was typed by hand and is now replaced`);
      }
      values[id] = result.value;
      saved[id] = result.value;
      source[id] = "agent";
      delete invalid[id];
    }
    // A field behind an unticked box: what they said shows the box applies, so it's ticked too
    // (unless this same call unticks it).
    for (const id of Object.keys(saved)) {
      const gate = fieldById(id)?.enabledBy;
      if (!gate || values[gate] === true) continue;
      if (patch[gate] === false) {
        rejected[id] = `${gate} is unticked, so this can't be filled`;
        delete saved[id];
        delete values[id];
        continue;
      }
      values[gate] = true;
      saved[gate] = true;
      source[gate] = "agent";
      notes.push(`${gate} was ticked, because ${id} was filled in`);
    }
    closeGates(values);
    for (const id of Object.keys(saved)) {
      const field = fieldById(id);
      const problem = field && mismatch(field, values[id], values);
      if (problem) {
        rejected[id] = `"${String(values[id])}" ${problem}`;
        delete saved[id];
        if (this.state.values[id] === undefined) {
          delete values[id];
        } else {
          values[id] = this.state.values[id];
        }
      }
    }
    if (Object.keys(saved).length > 0) {
      this.remember();
      this.set({ values, invalid, source, flashes: this.flash(saved) });
    }

    // What's still needed is in the `form` state.
    return { saved, rejected, notes };
  }

  clearByAgent(ids: string[]) {
    const values = { ...this.state.values };
    const invalid = { ...this.state.invalid };
    for (const id of ids.filter((id) => !this.state.locked.includes(id))) {
      delete values[id];
      delete invalid[id];
    }
    closeGates(values);
    this.remember();
    this.set({ values, invalid });

    return { cleared: ids };
  }

  undo() {
    const last = this.history.pop();
    if (!last) {
      return { undone: false, reason: "Nothing to undo" };
    }
    const changed = FIELDS.filter(
      (f) => !sameValue(last.values[f.id], this.state.values[f.id]),
    ).map((f) => f.id);
    this.set({ ...last, flashes: this.flash(last.values, changed) });

    return {
      undone: true,
      restored: Object.fromEntries(
        changed.map((id) => [id, last.values[id] ?? null]),
      ),
    };
  }

  setByHand(id: string, raw: Value) {
    const field = fieldById(id);
    if (this.state.locked.includes(id) || (field?.enabledBy && this.state.values[field.enabledBy] !== true)) {
      return;
    }
    const invalid = { ...this.state.invalid };
    delete invalid[id];
    const values = { ...this.state.values, [id]: raw };
    closeGates(values);
    this.set({
      values,
      source: { ...this.state.source, [id]: "hand" },
      invalid,
    });
  }

  commitHand(id: string) {
    const field = fieldById(id);
    const raw = this.state.values[id];
    if (!field || raw === undefined) {
      return;
    }
    const invalid = { ...this.state.invalid };
    const values = { ...this.state.values };
    if (isEmpty(raw)) {
      delete values[id];
      delete invalid[id];
    } else {
      const result = check(field, raw, new Date());
      const problem = "error" in result ? null : mismatch(field, result.value, values);
      if ("error" in result) {
        invalid[id] = result.error;
      } else if (problem) {
        invalid[id] = `This ${problem}`;
      } else {
        values[id] = result.value;
        delete invalid[id];
      }
    }
    this.set({ values, invalid });
  }

  focus(id: string | null) {
    this.set({ focused: id });
  }

  spotlight(id: string) {
    return this.show([id]);
  }

  /** Bring these fields into view and highlight them (unknown ids are left out). */
  show(ids: string[]) {
    const known = ids.filter((id) => fieldById(id));
    const unknown = ids.filter((id) => !fieldById(id));
    if (known.length === 0) {
      return { error: `No such fields: ${ids.join(", ")}` };
    }
    this.set({ spotlight: { ids: known, at: Date.now() } });

    return { shown: known, ...(unknown.length ? { unknown } : {}) };
  }

  /** The claim system accepted the claim under this number. */
  submitted(claim: string) {
    this.set({ claim });
  }

  /** A step can be opened once every step before it is confirmed. */
  reachable(step: StepId) {
    const index = STEPS.findIndex((s) => s.id === step);
    return STEPS.slice(0, index).every((s) => this.state.confirmed.includes(s.id));
  }

  /** The caller says a step is right. It must be complete, and the steps before it confirmed. */
  confirm(step: StepId) {
    const missing = neededByStep(this.state.values, this.state.invalid)[step];
    if (missing.length > 0) {
      throw new InteractionToolError(`Step ${stepNumber(step)} still needs: ${missing.join(", ")}.`);
    }
    if (!this.reachable(step)) {
      throw new InteractionToolError(`Confirm step ${stepNumber(step) - 1} first.`);
    }
    if (!this.state.confirmed.includes(step)) {
      this.set({ confirmed: [...this.state.confirmed, step] });
    }
  }

  /**
   * Start from a draft; hand-typed values are checked again. `locked`: fields on
   * file from the verified policy. `confirmed`: steps already confirmed.
   */
  load(draft: { values: Values; source: Record<string, Source>; claim: string | null; locked?: string[]; confirmed?: StepId[] }) {
    const invalid: Record<string, string> = {};
    for (const [id, value] of Object.entries(draft.values)) {
      const field = fieldById(id);
      const result = field && check(field, value, new Date());
      if (result && "error" in result) {
        invalid[id] = result.error;
      }
    }
    this.history = [];
    this.set({
      values: draft.values,
      source: draft.source,
      invalid,
      claim: draft.claim,
      locked: draft.locked ?? [],
      confirmed: draft.confirmed ?? [],
      flashes: {},
    });
  }

  reset() {
    this.history = [];
    this.set({
      values: {},
      invalid: {},
      source: {},
      flashes: {},
      spotlight: null,
      claim: null,
      locked: [],
      confirmed: [],
    });
  }

  private remember() {
    const { values, invalid, source } = this.state;
    this.history = [...this.history, { values, invalid, source }].slice(
      -UNDO_DEPTH,
    );
  }

  private flash(values: Values, ids = Object.keys(values)) {
    const flashes = { ...this.state.flashes };
    for (const id of ids) {
      flashes[id] = ++this.flashCount;
    }

    return flashes;
  }

  private set(patch: Partial<FormState>) {
    // A changed value takes back the confirmation of its step (loading sets confirmations itself).
    if (patch.values && !patch.confirmed) {
      const before = this.state.values;
      const after = patch.values;
      const changed = new Set(
        FIELDS.filter((f) => !GATES.has(f.id) && !sameValue(before[f.id], after[f.id])).map((f) => stepOf(f.id)?.id),
      );
      if (this.state.confirmed.some((step) => changed.has(step))) {
        patch = { ...patch, confirmed: this.state.confirmed.filter((step) => !changed.has(step)) };
      }
    }
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }
}
