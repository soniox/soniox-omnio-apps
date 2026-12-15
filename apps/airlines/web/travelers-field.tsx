// Who's flying: adults, children (2–11) and infants (under 2, on a lap), in a
// popover with steppers. The same rules as the server: at least one adult, at
// most four seats, no more infants than adults.
import { useEffect, useRef, useState } from "react";
import { CHILD_FARE_SHARE, INFANT_FEE_CENTS, type Party, partyLabel, partySize, seatedCount } from "../shared/fares.ts";
import { money } from "../shared/format.ts";
import { type Cabin, MAX_PASSENGERS } from "../shared/types.ts";
import { ChevronDown, UserIcon } from "./icons.tsx";

const ROWS: { key: keyof Party; label: string; sub: string }[] = [
  { key: "adults", label: "Adults", sub: "12 and older" },
  { key: "children", label: "Children", sub: "2 to 11, own seat" },
  { key: "infants", label: "Infants", sub: "Under 2, on a lap" },
];

function canChange(p: Party, key: keyof Party, by: 1 | -1): boolean {
  const next = { ...p, [key]: p[key] + by };
  if (next[key] < 0 || next.adults < 1) {
    return false;
  }

  return seatedCount(next) <= MAX_PASSENGERS && next.infants <= next.adults;
}

export function TravelersField({
  party,
  cabin,
  onChange,
  onCabin,
}: {
  party: Party;
  cabin: Cabin;
  onChange: (p: Party) => void;
  onCabin: (c: Cabin) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);

    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div className="al-travelers" ref={box}>
      <button type="button" className="al-travelers-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <UserIcon width={18} height={18} />
        <span className="al-travelers-long">
          {partyLabel(party)} · {cabin === "business" ? "Business" : "Economy"}
        </span>
        <span className="al-travelers-short">
          {partySize(party)} {partySize(party) === 1 ? "traveler" : "travelers"} · {cabin === "business" ? "Business" : "Economy"}
        </span>
        <ChevronDown width={16} height={16} className={open ? "is-open" : ""} />
      </button>
      {open && (
        <div className="al-travelers-pop" role="dialog" aria-label="Travelers and cabin">
          {ROWS.map((r) => (
            <div key={r.key} className="al-travelers-row">
              <div className="al-grow">
                <b>{r.label}</b>
                <span>{r.sub}</span>
              </div>
              <div className="al-stepper">
                <button type="button" aria-label={`Fewer ${r.label.toLowerCase()}`} disabled={!canChange(party, r.key, -1)} onClick={() => onChange({ ...party, [r.key]: party[r.key] - 1 })}>
                  −
                </button>
                <b>{party[r.key]}</b>
                <button type="button" aria-label={`More ${r.label.toLowerCase()}`} disabled={!canChange(party, r.key, 1)} onClick={() => onChange({ ...party, [r.key]: party[r.key] + 1 })}>
                  +
                </button>
              </div>
            </div>
          ))}
          <div className="al-travelers-row">
            <div className="al-grow">
              <b>Cabin</b>
            </div>
            <div className="al-segmented" role="radiogroup" aria-label="Cabin">
              {(["economy", "business"] as const).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={cabin === c} className={cabin === c ? "is-on" : ""} onClick={() => onCabin(c)}>
                  {c === "economy" ? "Economy" : "Business"}
                </button>
              ))}
            </div>
          </div>
          <p className="al-small al-muted">
            Children pay {Math.round(CHILD_FARE_SHARE * 100)}% of the adult fare. Infants sit on an adult's lap for {money(INFANT_FEE_CENTS)} per flight.
          </p>
          <button type="button" className="al-btn is-brand al-wide" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
