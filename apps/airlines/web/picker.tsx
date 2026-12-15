// A select that looks like the rest of the page: a field-shaped button and a
// popover list. Keyboard: Enter, Space or arrows open it; arrows move;
// Enter picks; Escape closes. Replaces native <select>s, whose arrows render
// differently everywhere. The list is drawn over the page (a portal into the
// app's root, fixed to the window), so a scrolling area never cuts it off; it
// opens upward when there's more room above, and closes when the page scrolls.
import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDown } from "./icons.tsx";

/** Where the list goes: below or above the button, at least as wide as it, and no taller than the room there is. */
function placeAt(button: HTMLElement): CSSProperties {
  const r = button.getBoundingClientRect();
  // The showcase's bar covers the bottom of the window.
  const floor = document.querySelector(".sx-bar")?.getBoundingClientRect().top ?? window.innerHeight;
  const below = floor - r.bottom - 12;
  const above = r.top - 12;
  const up = below < 240 && above > below;
  const room = Math.max(120, Math.min(380, (up ? above : below) - 6));

  return {
    position: "fixed",
    left: Math.max(8, Math.min(r.left, window.innerWidth - 8 - 360)),
    minWidth: r.width,
    ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }),
    ["--pop-room" as string]: `${room}px`,
  };
}

export interface PickerOption<T extends string> {
  value: T;
  label: string;
  /** A second, quieter line (e.g. the airport's name). */
  sub?: string;
  /** A badge on the right (e.g. the airport code). */
  tag?: string;
  disabled?: boolean;
}

export function Picker<T extends string>({
  label,
  value,
  options,
  onChange,
  variant = "field",
  ariaLabel,
  renderValue,
  searchable,
}: {
  /** Long lists: a filter box at the top of the popover (label, second line and tag are searched). */
  searchable?: boolean;
  label?: string;
  value: T;
  options: PickerOption<T>[];
  onChange: (value: T) => void;
  /** "field": the big search-bar field; "inline": a compact one for tables. */
  variant?: "field" | "inline";
  ariaLabel?: string;
  renderValue?: (o: PickerOption<T>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [q, setQ] = useState("");
  const fold = (x: string) => x.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const shown = searchable && q ? options.filter((o) => [o.label, o.sub ?? "", o.tag ?? ""].some((x) => fold(x).includes(fold(q)))) : options;
  const [place, setPlace] = useState<CSSProperties>({});
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) {
      return;
    }
    setQ("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    if (box.current) {
      setPlace(placeAt(box.current));
    }
    const inside = (t: EventTarget | null) => box.current?.contains(t as Node) || pop.current?.contains(t as Node);
    const close = (e: Event) => !inside(e.target) && setOpen(false);
    const resize = () => setOpen(false);
    document.addEventListener("mousedown", close);
    // The list stays where it opened: scrolling the page (not the list) or resizing closes it.
    document.addEventListener("scroll", close, true);
    window.addEventListener("resize", resize);

    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  const pick = (o: PickerOption<T>) => {
    if (!o.disabled) {
      onChange(o.value);
      setOpen(false);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => (a + step + Math.max(1, shown.length)) % Math.max(1, shown.length));
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault();
      if (shown[active]) {
        pick(shown[active]);
      }
    }
  };

  return (
    <div className={`al-picker is-${variant}`} ref={box}>
      <button
        type="button"
        className="al-picker-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel ?? label}
        onClick={() => setOpen(!open)}
        onKeyDown={onKey}
      >
        <span className="al-picker-text">
          {label && <span className="al-field-label">{label}</span>}
          <span className="al-picker-value">{renderValue ? renderValue(current) : current.label}</span>
        </span>
        <ChevronDown className={`al-picker-chevron${open ? " is-open" : ""}`} width={18} height={18} />
      </button>
      {open &&
        createPortal(
          <div className={`al-picker-pop is-${variant}`} ref={pop} style={place}>
            {searchable && (
              <input
                className="al-picker-search"
                autoFocus
                placeholder="Search city, airport or country"
                aria-label="Search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKey}
              />
            )}
            <ul className="al-picker-list" role="listbox" id={listId} aria-label={ariaLabel ?? label}>
              {shown.length === 0 && <li className="is-disabled al-picker-empty">Soniox Air doesn't fly there</li>}
              {shown.map((o, i) => (
                <li
                  key={o.value}
                  role="option"
                  aria-selected={o.value === value}
                  aria-disabled={o.disabled}
                  className={`${i === active ? "is-active" : ""}${o.value === value ? " is-selected" : ""}${o.disabled ? " is-disabled" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(o);
                  }}
                >
                  <span className="al-grow">
                    <span className="al-picker-option">{o.label}</span>
                    {o.sub && <span className="al-picker-sub">{o.sub}</span>}
                  </span>
                  {o.tag && <span className="al-picker-tag">{o.tag}</span>}
                  {o.value === value && !o.tag && <CheckIcon className="al-picker-check" width={16} height={16} />}
                </li>
              ))}
            </ul>
          </div>,
          box.current?.closest(".al") ?? document.body,
        )}
    </div>
  );
}
