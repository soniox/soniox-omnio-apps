// The travel dates: one button that opens a calendar (react-day-picker).
// One way picks a day; Return picks a range (out and back) in the same calendar.
import { useEffect, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { shortDate } from "../shared/format.ts";
import { CalendarIcon } from "./icons.tsx";

const toDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);

  return new Date(y, m - 1, d);
};
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function DateField({
  roundTrip,
  date,
  returnDate,
  min,
  max,
  onChange,
}: {
  roundTrip: boolean;
  date: string;
  returnDate: string;
  min: string;
  max: string;
  onChange: (date: string, returnDate: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState<"out" | "back">("out");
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

  const disabled = [{ before: toDate(min) }, { after: toDate(max) }];
  const dayMonth = (d: string) => shortDate(d).replace(/^\w+ /, "");
  const label = roundTrip ? `${dayMonth(date)} – ${returnDate ? dayMonth(returnDate) : "?"}` : shortDate(date);

  return (
    <div className="al-datefield" ref={box}>
      <button type="button" className="al-field-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => {
          setPicking("out");
          setOpen(!open);
        }}>
        <span>
          <span className="al-field-label">{roundTrip ? "Depart – Return" : "Depart"}</span>
          <span className="al-field-value">{label}</span>
        </span>
        <CalendarIcon className="al-field-icon" />
      </button>
      {open && (
        <div className="al-calendar" role="dialog" aria-label="Choose dates">
          {roundTrip ? (
            <DayPicker
              mode="range"
              numberOfMonths={2}
              defaultMonth={toDate(date)}
              disabled={disabled}
              selected={{ from: toDate(date), to: returnDate ? toDate(returnDate) : undefined }}
              onSelect={() => {}}
              onDayClick={(day, modifiers) => {
                if (modifiers.disabled) {
                  return;
                }
                const picked = toIso(day);
                // First click: the way out. Second click: the way back (or a new way out, if earlier).
                if (picking === "out" || picked < date) {
                  onChange(picked, "");
                  setPicking("back");
                } else {
                  onChange(date, picked);
                  setPicking("out");
                  setOpen(false);
                }
              }}
            />
          ) : (
            <DayPicker
              mode="single"
              numberOfMonths={2}
              defaultMonth={toDate(date)}
              disabled={disabled}
              selected={toDate(date)}
              onSelect={(d) => {
                if (d) {
                  onChange(toIso(d), "");
                  setOpen(false);
                }
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
