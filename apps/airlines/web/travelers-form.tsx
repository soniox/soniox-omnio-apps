// The traveler form on the trip step: one tab per traveler and one for the
// booking's contact, so four travelers don't make a long page. The traveler
// types into it, and the assistant fills it as it hears the details (enter_travelers);
// both write the same screen state. The server checks everything again.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DOC_TYPES, type DocType, GENDERS, type Gender } from "../shared/types.ts";
import { CheckIcon, UserIcon } from "./icons.tsx";
import { formErrors, international, type Screen, type Traveler } from "./screen.ts";
import { DOC_NUMBER, type FieldKey, FF_NUMBER, formatNational, NAME_MAX, PHONE_COUNTRIES, phoneCountryOf } from "../shared/traveler-rules.ts";
import { Picker } from "./picker.tsx";

const GENDER_LABEL: Record<Gender, string> = { female: "Female", male: "Male", unspecified: "X" };
const DOC_LABEL: Record<DocType, string> = { passport: "Passport", national_id: "ID card" };

const has = (x: string) => x.trim().length > 0;
const travelerDone = (t: Traveler, abroad: boolean) =>
  has(t.firstName) && has(t.lastName) && Boolean(t.gender) && has(t.birthDate) && (!abroad || (has(t.nationality) && Boolean(t.docType) && has(t.docNumber) && has(t.docCountry) && has(t.docExpiry)));

/** A date as three short boxes (day, month, year), kept as YYYY-MM-DD once complete. */
function DateBoxes({ value, onChange, onBlur, label }: { value: string; onChange: (v: string) => void; onBlur: () => void; label: string }) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [d, setD] = useState(parts?.[3] ?? "");
  const [m, setM] = useState(parts?.[2] ?? "");
  const [y, setY] = useState(parts?.[1] ?? "");
  const mRef = useRef<HTMLInputElement>(null);
  const yRef = useRef<HTMLInputElement>(null);
  // The assistant filled it: show its value.
  useEffect(() => {
    const p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (p) {
      setD(p[3]);
      setM(p[2]);
      setY(p[1]);
    } else if (!value) {
      setD("");
      setM("");
      setY("");
    }
  }, [value]);
  const emit = (dd: string, mm: string, yy: string) => onChange(dd && mm && yy.length === 4 ? `${yy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}` : "");
  const digits = (x: string, n: number) => x.replace(/\D/g, "").slice(0, n);

  return (
    <div className="al-datebox" role="group" aria-label={label}>
      <input
        inputMode="numeric"
        placeholder="DD"
        aria-label={`${label}: day`}
        value={d}
        onBlur={onBlur}
        onChange={(e) => {
          const v = digits(e.target.value, 2);
          setD(v);
          emit(v, m, y);
          if (v.length === 2) {
            mRef.current?.focus();
          }
        }}
      />
      <input
        ref={mRef}
        inputMode="numeric"
        placeholder="MM"
        aria-label={`${label}: month`}
        value={m}
        onBlur={onBlur}
        onChange={(e) => {
          const v = digits(e.target.value, 2);
          setM(v);
          emit(d, v, y);
          if (v.length === 2) {
            yRef.current?.focus();
          }
        }}
      />
      <input
        ref={yRef}
        className="is-year"
        inputMode="numeric"
        placeholder="YYYY"
        aria-label={`${label}: year`}
        value={y}
        onBlur={onBlur}
        onChange={(e) => {
          const v = digits(e.target.value, 4);
          setY(v);
          emit(d, m, v);
        }}
      />
    </div>
  );
}

function Field({ label, children, wide, error }: { label: string; children: ReactNode; wide?: boolean; error?: string }) {
  return (
    <label className={`${wide ? "is-wide" : ""}${error ? " is-invalid" : ""}`}>
      <span>{label}</span>
      {children}
      {error && <small className="al-field-error">{error}</small>}
    </label>
  );
}

// Input masks: what each field can hold at all, so most mistakes can't be typed.
const lettersOnly = (v: string) => v.replace(/[^\p{L}' .-]/gu, "").replace(/\s{2,}/g, " ");
const nameOnly = (v: string) => v.replace(/[^\p{L}' -]/gu, "").replace(/\s{2,}/g, " ");
const alnumUpper = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function TravelersForm({
  screen,
  setScreen,
  onTyped,
  today,
  showRequired,
}: {
  /** Mark empty required fields too (after the traveler tried to continue). */
  showRequired: boolean;
  /** The sandbox's today, YYYY-MM-DD. */
  today: string;
  screen: Screen;
  setScreen: (f: (s: Screen) => Screen) => void;
  /** A field lost focus after the traveler changed it. */
  onTyped: () => void;
}) {
  const abroad = international(screen);
  const [docOpen, setDocOpen] = useState<Record<number, boolean>>({});
  const sections = useRef<(HTMLElement | null)[]>([]);
  // The section the assistant is asking about (or just filled) scrolls into view.
  useEffect(() => {
    sections.current[Math.min(screen.formTab, screen.names.length)]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [screen.formTab]);

  const set = (i: number, patch: Partial<Traveler>) =>
    setScreen((s) => ({ ...s, namesBy: { who: "traveler", at: Date.now() }, names: s.names.map((x, j) => (j === i ? { ...x, ...patch } : x)) }));
  const setContact = (patch: Partial<Screen["contact"]>) => setScreen((s) => ({ ...s, namesBy: { who: "traveler", at: Date.now() }, contact: { ...s.contact, ...patch } }));
  const errors = formErrors(screen, today);
  /** A field's error to show: a wrong value at once, an empty required one only once they tried to continue. */
  const errOf = (i: number, f: FieldKey) => {
    const e = errors.travelers[i]?.[f];

    return e && (e !== "Required" || showRequired) ? (e === "Required" ? "Required" : e) : undefined;
  };
  const contactErr = (f: "email" | "phone") => {
    const e = errors.contact[f];

    return e && (e !== "Required" || showRequired) ? e : undefined;
  };
  const cc = PHONE_COUNTRIES.find((c) => c.iso === screen.contact.phoneCountry) ?? phoneCountryOf(screen.contact.phone) ?? null;
  const national = cc ? screen.contact.phone.replace(/\D/g, "").slice(cc.code.length) : "";
  const setPhone = (country: (typeof PHONE_COUNTRIES)[number] | null, digits: string) =>
    setContact({ phoneCountry: country?.iso ?? "", phone: country ? `+${country.code} ${formatNational(digits.slice(0, country.max), country.groups)}`.trim() : "" });
  const contactDone = has(screen.contact.email) && has(screen.contact.phone);

  return (
    <div className="al-tform">
      {screen.names.map((t, i) => {
        const showDoc = abroad || docOpen[i] || [t.docType, t.docNumber, t.docCountry, t.docExpiry, t.frequentFlyer].some((x) => has(x));
        const n = i + 1;

        return (
          <section key={i} className={`al-tform-body${screen.formTab === i ? " is-current" : ""}`} ref={(el) => {
            sections.current[i] = el;
          }} aria-label={`Traveler ${n}`}>
            <div className="al-tform-head">
              <span className="al-tform-title">
                {travelerDone(t, abroad) ? <CheckIcon width={16} height={16} className="al-ok" /> : <UserIcon width={16} height={16} />}
                <b>{has(t.firstName) ? `${t.firstName} ${t.lastName}`.trim() : `Traveler ${n}`}</b>
              </span>
              <span className="al-small al-muted">{t.type === "adult" ? "Adult, 12+" : t.type === "child" ? "Child, 2 to 11" : "Infant under 2, on a lap"}</span>
            </div>
            <div className="al-traveler-fields is-3">
              <Field label="First name" error={errOf(i, "firstName")}>
                <input aria-label={`Traveler ${n} first name`} value={t.firstName} maxLength={NAME_MAX} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { firstName: nameOnly(e.target.value) })} />
              </Field>
              <Field label="Last name" error={errOf(i, "lastName")}>
                <input aria-label={`Traveler ${n} last name`} value={t.lastName} maxLength={NAME_MAX} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { lastName: nameOnly(e.target.value) })} />
              </Field>
              <Field label="Gender, as on the document" error={errOf(i, "gender")}>
                <div className="al-segmented al-tform-seg" role="radiogroup" aria-label={`Traveler ${n} gender`}>
                  {GENDERS.map((g) => (
                    <button
                      key={g}
                      type="button"
                      role="radio"
                      aria-checked={t.gender === g}
                      className={t.gender === g ? "is-on" : ""}
                      onClick={() => {
                        set(i, { gender: g });
                        setTimeout(onTyped, 0);
                      }}
                    >
                      {GENDER_LABEL[g]}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Date of birth" error={errOf(i, "birthDate")}>
                <DateBoxes label={`Traveler ${n} date of birth`} value={t.birthDate} onBlur={onTyped} onChange={(v) => set(i, { birthDate: v })} />
              </Field>
              <Field label={abroad ? "Nationality" : "Nationality (optional)"} error={errOf(i, "nationality")}>
                <input aria-label={`Traveler ${n} nationality`} value={t.nationality} maxLength={40} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { nationality: lettersOnly(e.target.value) })} />
              </Field>
              {showDoc && (
                <>
                  <Field label="Document" error={errOf(i, "docType")}>
                    <div className="al-segmented al-tform-seg" role="radiogroup" aria-label={`Traveler ${n} document type`}>
                      {DOC_TYPES.map((d) => (
                        <button key={d} type="button" role="radio" aria-checked={t.docType === d} className={t.docType === d ? "is-on" : ""} onClick={() => set(i, { docType: d })}>
                          {DOC_LABEL[d]}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field label="Document number" error={errOf(i, "docNumber")}>
                    <input aria-label={`Traveler ${n} document number`} value={t.docNumber} maxLength={DOC_NUMBER.max} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { docNumber: alnumUpper(e.target.value) })} />
                  </Field>
                  <Field label="Issuing country" error={errOf(i, "docCountry")}>
                    <input aria-label={`Traveler ${n} issuing country`} value={t.docCountry} maxLength={40} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { docCountry: lettersOnly(e.target.value) })} />
                  </Field>
                  <Field label="Document expires" error={errOf(i, "docExpiry")}>
                    <DateBoxes label={`Traveler ${n} document expiry`} value={t.docExpiry} onBlur={onTyped} onChange={(v) => set(i, { docExpiry: v })} />
                  </Field>
                  <Field label="Frequent flyer (optional)" error={errOf(i, "frequentFlyer")}>
                    <input aria-label={`Traveler ${n} frequent flyer number`} value={t.frequentFlyer} maxLength={FF_NUMBER.max} autoComplete="off" onBlur={onTyped} onChange={(e) => set(i, { frequentFlyer: alnumUpper(e.target.value) })} />
                  </Field>
                </>
              )}
            </div>
            {!showDoc && (
              <button type="button" className="al-link al-tform-more" onClick={() => setDocOpen((o) => ({ ...o, [i]: true }))}>
                Add passport or ID (optional on domestic flights)
              </button>
            )}
          </section>
        );
      })}

      <section className={`al-tform-body${screen.formTab >= screen.names.length ? " is-current" : ""}`} ref={(el) => {
          sections.current[screen.names.length] = el;
        }} aria-label="Contact">
        <div className="al-tform-head">
          <span className="al-tform-title">
            {contactDone ? <CheckIcon width={16} height={16} className="al-ok" /> : null}
            <b>Contact for travel updates</b>
          </span>
        </div>
        <div className="al-traveler-fields is-3">
          <Field label="Email" error={contactErr("email")}>
            <input type="email" inputMode="email" aria-label="Contact email" value={screen.contact.email} maxLength={100} autoComplete="off" onBlur={onTyped} onChange={(e) => setContact({ email: e.target.value.replace(/\s/g, "") })} />
          </Field>
          <Field label="Phone" error={contactErr("phone")} wide>
            <div className="al-phone-field">
              <Picker
                variant="inline"
                searchable
                ariaLabel="Country code"
                value={cc?.iso ?? ""}
                options={[
                  ...(cc ? [] : [{ value: "", label: "Code" }]),
                  ...PHONE_COUNTRIES.map((c) => ({ value: c.iso, label: `+${c.code}`, sub: c.name, tag: c.iso })),
                ]}
                renderValue={(o) => <>{o.label}</>}
                onChange={(iso) => {
                  setPhone(PHONE_COUNTRIES.find((c) => c.iso === iso) ?? null, national);
                  setTimeout(onTyped, 0);
                }}
              />
              <input
                type="tel"
                inputMode="tel"
                aria-label="Contact phone number"
                placeholder={cc ? formatNational("0".repeat(cc.min), cc.groups).replace(/0/g, "0") : "Pick the code first"}
                disabled={!cc}
                value={cc ? formatNational(national, cc.groups) : ""}
                autoComplete="off"
                onBlur={onTyped}
                onChange={(e) => setPhone(cc, e.target.value.replace(/\D/g, ""))}
              />
            </div>
          </Field>
        </div>
      </section>
    </div>
  );
}
