export type Kind =
  | "text"
  | "longtext"
  | "email"
  | "phone"
  | "date"
  | "time"
  | "year"
  | "policy"
  | "plate"
  | "vin"
  | "select"
  | "multi"
  | "yesno"
  | "check";

export type Value = string | string[] | boolean;

export interface Field {
  id: string;
  label: string;
  kind: Kind;
  required?: boolean;
  options?: string[];
  when?: { field: string; is: string };
  /** Disabled (shown greyed, can't be filled) until this checkbox is ticked. */
  enabledBy?: string;
  hint?: string;
  past?: boolean;
  /** Must equal another field's value (a signature matching the full name). */
  matches?: string;
}

export interface Section {
  id: string;
  title: string;
  fields: Field[];
}

export interface Step {
  id: StepId;
  number: number;
  title: string;
  sections: Section[];
}

export type StepId = "parties" | "incident" | "agreement";

export const INSURERS = [
  "Insuriox",
  "Alpine Shield",
  "Northwind Insurance",
  "Bluepeak",
  "Crown & Anchor",
  "Pacific Crest",
  "Golden State Auto",
  "Sunline Insurance",
  "Meridian Direct",
  "Other",
  "Not known",
];

export const DAMAGE = [
  "Front",
  "Front left",
  "Front right",
  "Windshield",
  "Left side",
  "Right side",
  "Roof",
  "Rear left",
  "Rear right",
  "Rear",
];


/** The claim form: three steps, filled in any order, walked in order at the end. */
export const STEPS: Step[] = [
  {
    id: "parties",
    number: 1,
    title: "Involved parties",
    sections: [
      {
        id: "you",
        title: "You, the policyholder",
        fields: [
          {
            id: "policy_number",
            label: "Policy number",
            kind: "policy",
            required: true,
            hint: "Like SI4827193",
          },
          { id: "full_name", label: "Full name", kind: "text", required: true },
          { id: "date_of_birth", label: "Date of birth", kind: "date", required: true, past: true },
          { id: "email", label: "Email", kind: "email", required: true },
          { id: "phone", label: "Phone", kind: "phone", required: true },
          { id: "address", label: "Home address", kind: "text", required: true, hint: "Street, city, state and ZIP" },
        ],
      },
      {
        id: "other",
        title: "The other driver",
        fields: [
          {
            id: "other_driver_involved",
            label: "Another driver was involved",
            kind: "check",
            hint: "Tick it when another vehicle was involved, even if nothing is known about its driver; it turns on the other driver's and other vehicle's fields",
          },
          { id: "other_name", label: "Name", kind: "text", enabledBy: "other_driver_involved" },
          { id: "other_phone", label: "Phone", kind: "phone", enabledBy: "other_driver_involved" },
          {
            id: "other_insurer",
            label: "Insurer",
            kind: "select",
            options: INSURERS,
            hint: "An insurer that isn't listed is Other",
            enabledBy: "other_driver_involved",
          },
          { id: "other_policy", label: "Their policy number", kind: "text", enabledBy: "other_driver_involved" },
        ],
      },
    ],
  },
  {
    id: "incident",
    number: 2,
    title: "Vehicles and what happened",
    sections: [
      {
        id: "vehicle",
        title: "Your vehicle",
        fields: [
          { id: "plate", label: "License plate", kind: "plate", required: true },
          { id: "vin", label: "VIN", kind: "vin", hint: "17 characters" },
          { id: "make", label: "Make", kind: "text", required: true },
          { id: "model", label: "Model", kind: "text", required: true },
          { id: "year", label: "Year", kind: "year", required: true },
        ],
      },
      {
        id: "other_vehicle",
        title: "The other vehicle, if known",
        fields: [
          { id: "other_plate", label: "License plate", kind: "plate", enabledBy: "other_driver_involved" },
          { id: "other_make", label: "Make", kind: "text", enabledBy: "other_driver_involved" },
          { id: "other_model", label: "Model", kind: "text", enabledBy: "other_driver_involved" },
          { id: "other_color", label: "Color", kind: "text", enabledBy: "other_driver_involved" },
        ],
      },
      {
        id: "accident",
        title: "What happened",
        fields: [
          { id: "accident_date", label: "Date", kind: "date", required: true, past: true },
          { id: "accident_time", label: "Time", kind: "time", required: true },
          { id: "location", label: "Where it happened", kind: "text", required: true },
          {
            id: "conditions",
            label: "Road conditions",
            kind: "select",
            required: true,
            options: ["Dry", "Wet", "Snow or ice", "Fog", "Dark"],
          },
          { id: "description", label: "In your own words", kind: "longtext", required: true },
          {
            id: "fault",
            label: "Whose fault, in your view",
            kind: "select",
            required: true,
            options: ["The other driver", "Me", "Both of us", "Not sure"],
          },
          { id: "police_called", label: "Police called", kind: "yesno", required: true },
          {
            id: "police_report",
            label: "Police report number",
            kind: "text",
            when: { field: "police_called", is: "yes" },
          },
          { id: "injured", label: "Was anyone hurt", kind: "yesno", required: true },
          {
            id: "injury_details",
            label: "Who, and how",
            kind: "longtext",
            required: true,
            when: { field: "injured", is: "yes" },
          },
        ],
      },
      {
        id: "damage_section",
        title: "Damage",
        fields: [
          { id: "damage", label: "Where your car is damaged", kind: "multi", required: true, options: DAMAGE },
          { id: "drivable", label: "Can the car still be driven", kind: "yesno", required: true },
        ],
      },
    ],
  },
  {
    id: "agreement",
    number: 3,
    title: "Review and agreement",
    sections: [
      {
        id: "legal",
        title: "Agreement",
        fields: [
          {
            id: "declaration",
            label: "I confirm the information in this claim is true and complete to the best of my knowledge",
            kind: "check",
            required: true,
          },
          {
            id: "consent_processing",
            label:
              "I agree that Insuriox may use this information to handle my claim and share it with the other driver's insurer",
            kind: "check",
            required: true,
          },
          {
            id: "consent_contact",
            label: "Insuriox may contact me by email and phone about this claim",
            kind: "check",
          },

        ],
      },
    ],
  },
];

export const SECTIONS = STEPS.flatMap((step) => step.sections);

export const FIELDS = SECTIONS.flatMap((s) => s.fields);

export const stepOf = (fieldId: string) =>
  STEPS.find((step) => step.sections.some((s) => s.fields.some((f) => f.id === fieldId)));

export const fieldById = (id: string) => FIELDS.find((f) => f.id === id);

export type Values = Record<string, Value>;

const isEmpty = (value: Value | undefined) =>
  value === undefined ||
  value === "" ||
  value === false ||
  (Array.isArray(value) && value.length === 0);

export const visible = (field: Field, values: Values) =>
  !field.when || values[field.when.field] === field.when.is;

/** A field turned on by a checkbox (enabledBy) can only be filled while that box is ticked. */
export const enabled = (field: Field, values: Values) => !field.enabledBy || values[field.enabledBy] === true;

/** The fields a checkbox turns on. */
export const enabledFields = (gate: string) => FIELDS.filter((f) => f.enabledBy === gate).map((f) => f.id);


const isoDate = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

type Checked = { value: Value } | { error: string };

const asText = (value: Value) =>
  Array.isArray(value) ? value.join(", ") : String(value);

const option = (field: Field, value: string) =>
  field.options?.find((o) => o.toLowerCase() === value.trim().toLowerCase());

export function check(field: Field, raw: Value, today: Date): Checked {
  const text = asText(raw).trim();
  switch (field.kind) {
    case "policy": {
      const policy = text.toUpperCase().replace(/[\s.-]/g, "");
      if (!/^[A-Z]{2}\d{7}$/.test(policy)) {
        return {
          error: `"${policy}" isn't a policy number: two letters, then seven digits`,
        };
      }

      return { value: policy };
    }
    case "plate": {
      const plate = text.toUpperCase().replace(/\s+/g, " ");
      if (!/^[A-Z0-9][A-Z0-9 -]{1,10}$/.test(plate)) {
        return { error: `"${plate}" doesn't look like a license plate` };
      }

      return { value: plate };
    }
    case "vin": {
      const vin = text.toUpperCase().replace(/[\s-]/g, "");
      if (vin.length !== 17) {
        return {
          error: `"${vin}" has ${vin.length} characters; a VIN has 17`,
        };
      }
      if (/[IOQ]/.test(vin)) {
        return {
          error: `"${vin}": a VIN never has I, O or Q, so it's probably 1 or 0`,
        };
      }
      if (!/^[A-Z0-9]+$/.test(vin)) {
        return { error: `"${vin}" has characters a VIN can't have` };
      }
      // No check-digit test: it's a demo, and people make VINs up.
      return { value: vin };
    }
    case "email": {
      const email = text.toLowerCase().replace(/\s+/g, "");
      if (!/^[^@]+@[^@]+\.[a-z]{2,}$/.test(email)) {
        return { error: `"${email}" isn't an email address` };
      }

      return { value: email };
    }
    case "phone": {
      const phone = text.replace(/[^\d+]/g, "");
      const digits = phone.replace(/\D/g, "").length;
      if (digits < 6 || digits > 15) {
        return { error: `"${text}" has ${digits} digits; that's not a phone` };
      }

      return { value: phone };
    }
    case "date": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        return { error: `"${text}": give the date as YYYY-MM-DD` };
      }
      const date = new Date(`${text}T12:00:00`);
      if (Number.isNaN(date.getTime()) || isoDate(date) !== text) {
        return { error: `${text} isn't a real date` };
      }
      if (field.past && text > isoDate(today)) {
        return {
          error: `${text} is in the future; today is ${isoDate(today)}`,
        };
      }

      return { value: text };
    }
    case "time": {
      const match = text.match(/^(\d{1,2}):(\d{2})$/);
      if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
        return { error: `"${text}": give the time as HH:MM, 24-hour` };
      }

      return { value: `${match[1]?.padStart(2, "0")}:${match[2]}` };
    }
    case "year": {
      const year = Number(text);
      if (
        !Number.isInteger(year) ||
        year < 1950 ||
        year > today.getFullYear() + 1
      ) {
        return { error: `"${text}" isn't a model year` };
      }

      return { value: String(year) };
    }
    case "select": {
      const picked = option(field, text);
      if (!picked) {
        return {
          error: `"${text}" isn't an option; pick one of: ${field.options?.join(", ")}`,
        };
      }

      return { value: picked };
    }
    case "multi": {
      const items = Array.isArray(raw) ? raw : text.split(",");
      const picked = items.map((item) => option(field, item));
      const wrong = items.filter((_, i) => !picked[i]);
      if (wrong.length > 0) {
        return {
          error: `${wrong.join(", ")} isn't an option; pick from: ${field.options?.join(", ")}`,
        };
      }

      return {
        value: field.options?.filter((o) => picked.includes(o)) ?? [],
      };
    }
    case "yesno": {
      const answer = text.toLowerCase();
      if (answer !== "yes" && answer !== "no") {
        return { error: `"${text}": answer yes or no` };
      }

      return { value: answer };
    }
    case "check": {
      if (raw !== true && text !== "true") {
        return {
          error: "Only true: the person ticks it themselves or says yes",
        };
      }

      return { value: true };
    }
    default: {
      if (!text) {
        return { error: "Empty" };
      }

      return { value: text };
    }
  }
}

const normalized = (value: Value | undefined) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

/** Why a filled value doesn't fit the rest of the form (a signature that isn't the full name), or null. */
export function mismatch(field: Field, value: Value | undefined, values: Values): string | null {
  if (!field.matches || isEmpty(value)) {
    return null;
  }
  const other = fieldById(field.matches);
  if (normalized(value) !== normalized(values[field.matches])) {
    return `must be exactly the ${other?.label.toLowerCase() ?? field.matches} on the form`;
  }

  return null;
}

export function stillNeeded(values: Values, invalid: Record<string, string>) {
  return FIELDS.filter(
    (f) =>
      f.required && visible(f, values) && (isEmpty(values[f.id]) || invalid[f.id] || mismatch(f, values[f.id], values)),
  ).map((f) => f.id);
}

/** What's still needed, per step, in step order. */
export const neededByStep = (values: Values, invalid: Record<string, string>) => {
  const needed = stillNeeded(values, invalid);

  return Object.fromEntries(
    STEPS.map((step) => [step.id, needed.filter((id) => stepOf(id)?.id === step.id)]),
  ) as Record<StepId, string[]>;
};

export const filled = (values: Values) =>
  Object.fromEntries(
    Object.entries(values).filter(([id, value]) => {
      const field = fieldById(id);

      return field && visible(field, values) && !isEmpty(value);
    }),
  );

export { isEmpty, isoDate };
