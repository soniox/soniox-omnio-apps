// Presentation pieces shared by the three tabs: flight cards, the seat map,
// the quote card. They render data from the server; the tab decides what a
// click does.
import { type ReactNode, useEffect, useState } from "react";
import { cabinLabel, city, duration, money, shortDate } from "../shared/format.ts";
import type { Cabin, Flight, Quote, SeatMap } from "../shared/types.ts";
import { CheckIcon, PencilIcon, PlaneIcon } from "./icons.tsx";
import { usePointing } from "./pointing.tsx";

export function Section({
  title,
  subtitle,
  right,
  children,
  tone,
  hero,
}: {
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  tone?: "bad" | "ok";
  hero?: boolean;
}) {
  return (
    <section className={`al-section al-rise${tone ? ` is-${tone}` : ""}${hero ? " is-hero" : ""}`}>
      <header className="al-section-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="al-muted">{subtitle}</p>}
        </div>
        {right}
      </header>
      {children}
    </section>
  );
}

/** Days between two local dates, e.g. 1 for an overnight arrival. */
const dayShift = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Departure and arrival with the journey between: duration above the line, a dot per stop on it (where in the trip it falls), stops below. */
function Itinerary({ flight }: { flight: Flight }) {
  const days = dayShift(flight.date, flight.arriveDate);
  const stops = flight.layovers ?? [];
  const start = Date.parse(flight.departUtc);
  const total = Date.parse(flight.arriveUtc) - start;
  // A stop's dot sits in the middle of its wait, as a share of the whole trip.
  const dots = (flight.legs ?? []).slice(0, -1).map((leg, i) => {
    const mid = Date.parse(leg.arriveUtc) + (stops[i]?.minutes ?? 0) * 30_000;

    return Math.min(90, Math.max(10, ((mid - start) / total) * 100));
  });
  const stopText = stops.length
    ? `${stops.length} stop${stops.length > 1 ? "s" : ""} · ${stops.map((l) => (stops.length > 1 ? l.airport : `${duration(l.minutes)} in ${l.airport}`)).join(", ")}`
    : "Nonstop";

  return (
    <div className="al-fc-route">
      <div className="al-fc-end">
        <div className="al-fc-time">{flight.depart}</div>
        <div className="al-fc-code" title={city(flight.from)}>{flight.from}</div>
      </div>
      <div className="al-fc-path">
        <span className="al-fc-dur">{duration(flight.durationMin)}</span>
        <span className="al-fc-line">
          {dots.map((left, i) => (
            <i key={i} style={{ left: `${left}%` }} />
          ))}
        </span>
        <span
          className={`al-fc-stops${stops.length ? " is-stops" : ""}`}
          title={stops.map((l) => `${duration(l.minutes)} in ${city(l.airport)}`).join(", ") || undefined}
        >
          {stopText}
        </span>
      </div>
      <div className="al-fc-end is-arrive">
        <div className="al-fc-time">
          {flight.arrive}
          {days > 0 && <sup>+{days}</sup>}
        </div>
        <div className="al-fc-code" title={city(flight.to)}>{flight.to}</div>
      </div>
    </div>
  );
}

export function FlightCard({
  flight,
  option,
  cabin,
  passengers,
  selected,
  onSelect,
  note,
  price = true,
  tag,
  totalCents,
  pointAs,
}: {
  flight: Flight;
  /** What the agent reads in `pointing_at` while the mouse is on the card ("outbound option 2"). */
  pointAs?: string;
  /** The number the agent reads out ("option 2"). */
  option?: number;
  cabin: Cabin;
  passengers: number;
  selected?: boolean;
  onSelect?: () => void;
  note?: string;
  price?: boolean;
  /** What the whole party pays, when it isn't just fare × passengers (children, infants). */
  totalCents?: number;
  /** A badge on the card, e.g. "Cheapest". */
  tag?: { text: string; tone: "ok" | "brand" };
}) {
  const cancelled = flight.status === "cancelled";
  const soldOut = !cancelled && flight.seatsLeft[cabin] < passengers;
  const disabled = cancelled || soldOut;
  const numbers = flight.legs ? flight.legs.map((l) => l.number) : [flight.number];
  const fare = flight.fares[cabin];
  const fewLeft = !disabled && flight.seatsLeft[cabin] <= 9;
  const total = totalCents ?? fare * passengers;
  const point = usePointing();
  const state = cancelled ? ", cancelled" : soldOut ? ", sold out" : selected ? ", selected" : "";

  return (
    <div className={`al-fc al-rise${selected ? " is-selected" : ""}${disabled ? " is-off" : ""}`} {...point(pointAs ? `${pointAs}: ${flight.flightId}, departs ${flight.depart}${state}` : null)}>
      <Itinerary flight={flight} />
      <div className="al-fc-meta">
        {option !== undefined && <span className="al-fc-num">Option {option}</span>}
        <span className="al-fc-flights">
          {numbers.join(" · ")}
          {!flight.legs && <span className="al-fc-plane"> · {flight.aircraft}</span>}
        </span>
        {tag && <span className={`al-fc-badge is-${tag.tone}`}>{tag.text}</span>}
        {fewLeft && <span className="al-fc-left">{flight.seatsLeft[cabin]} left</span>}
      </div>
      <div className="al-fc-price">
        {cancelled ? (
          <span className="al-pill is-bad">Cancelled</span>
        ) : soldOut ? (
          <span className="al-pill">Sold out</span>
        ) : price ? (
          <>
            <div className="al-fc-fare">{money(fare)}</div>
            <div className="al-fc-sub">{total !== fare ? (totalCents !== undefined && totalCents !== fare * passengers ? "per adult" : "per person") : "per person"}</div>
            {total !== fare && <div className="al-fc-sub">{money(total)} total</div>}
          </>
        ) : (
          note && <div className="al-small al-ok">{note}</div>
        )}
      </div>
      {onSelect && !disabled && (
        <button type="button" className={`al-btn al-fc-btn ${selected ? "is-ok" : "is-brand"}`} onClick={onSelect} aria-pressed={selected}>
          {selected ? (
            <>
              <CheckIcon width={16} height={16} /> Selected
            </>
          ) : (
            "Select"
          )}
        </button>
      )}
    </div>
  );
}

export function FlightLine({ flight, cabin, extra }: { flight: Flight; cabin?: Cabin; extra?: ReactNode }) {
  return (
    <div className="al-legline">
      <span className="al-mark">
        <PlaneIcon width={20} height={20} />
      </span>
      <div className="al-grow">
        <div className="al-strong">
          {flight.number} · {flight.depart} {flight.from} → {flight.arrive}
          {flight.arriveDate !== flight.date && <sup className="al-bad">+1</sup>} {flight.to}
        </div>
        <div className="al-small al-muted">
          {shortDate(flight.date)} · {city(flight.from)} to {city(flight.to)} · {duration(flight.durationMin)}
          {cabin ? ` · ${cabinLabel(cabin)}` : ""}
        </div>
      </div>
      {extra}
    </div>
  );
}

export function SeatMapView({
  map,
  cabin,
  picked,
  suggestions,
  onPick,
  mine = {},
}: {
  map: SeatMap;
  cabin: Cabin;
  picked: string[];
  suggestions?: string[][];
  onPick?: (seat: string) => void;
  /** Seats this booking already holds: seat → initial. */
  mine?: Record<string, string>;
}) {
  const point = usePointing();
  const taken = new Set(map.taken);
  const pickedSet = new Set(picked);
  const suggested = new Set((suggestions ?? []).flat());
  const c = map.cabins.find((x) => x.cabin === cabin)!;
  const cols = `24px repeat(${c.layout.length}, var(--seat, 30px))`;

  return (
    <div className="al-seatmap">
      <div className="al-plane">
        <div className="al-seatgrid al-seat-letters" style={{ gridTemplateColumns: cols }}>
          <span />
          {c.layout.map((l, i) => (
            <span key={i}>{l ?? ""}</span>
          ))}
        </div>
        <div className="al-seatrows">
          {c.rows.map((row) => (
            <div key={row} className="al-seatgrid" style={{ gridTemplateColumns: cols }}>
              <span className="al-rownum">{row}</span>
              {c.layout.map((l, i) => {
                if (l === null) {
                  return <span key={i} />;
                }
                const seat = `${row}${l}`;
                const isMine = seat in mine;
                const isPicked = pickedSet.has(seat);
                const isTaken = taken.has(seat) && !isPicked && !isMine;
                const cls = isPicked || isMine ? "is-picked" : isTaken ? "is-taken" : suggested.has(seat) ? "is-suggested" : "";

                return (
                  <button
                    key={i}
                    type="button"
                    className={`al-seat ${cls}`}
                    disabled={isTaken || !onPick}
                    onClick={() => onPick?.(seat)}
                    {...point(onPick ? `seat ${seat} on ${map.flightId}${isTaken ? ", taken" : isPicked || isMine ? ", already picked" : ", free"}` : null)}
                    aria-label={`Seat ${seat}${isTaken ? ", taken" : isPicked ? ", picked" : ""}`}
                  >
                    {isMine ? mine[seat] : isPicked ? <CheckIcon width={14} height={14} /> : ""}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="al-legend al-small al-muted">
        <span><i className="al-seat" /> Free</span>
        {suggestions && suggestions.length > 0 && (
          <span>
            <i className="al-seat is-suggested" /> Together
          </span>
        )}
        <span><i className="al-seat is-taken" /> Taken</span>
        <span><i className="al-seat is-picked" /> Yours</span>
      </div>
    </div>
  );
}

export function QuoteCard({
  quote,
  onConfirm,
  onEdit,
  busy,
  error,
}: {
  quote: Quote;
  onConfirm: () => void;
  /** Back to the editable trip (names, seats): the review is dropped. */
  onEdit?: () => void;
  busy: boolean;
  error: string | null;
}) {
  const diff = quote.priceDiffCents;

  return (
    <div className="al-quote al-rise">
      <div className="al-quote-head">
        <span className="al-eyebrow">Review · {quote.quoteId}</span>
        <h3>{quote.title}</h3>
        {onEdit && (
          <button type="button" className="al-link al-quote-edit" onClick={onEdit}>
            <PencilIcon width={16} height={16} /> Edit details
          </button>
        )}
      </div>
      <ul>
        {quote.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <div className="al-quote-foot">
        <div>
          <div className="al-price">{diff > 0 ? money(diff) : diff < 0 ? `${money(-diff)} back` : "Free"}</div>
          <div className="al-small al-muted">{quote.kind === "booking" ? "Total, taxes included" : diff > 0 ? "To pay" : diff < 0 ? "Refund to your card" : "No charge"}</div>
        </div>
        {quote.status === "open" ? (
          <button type="button" className="al-btn is-cta is-big" disabled={busy} onClick={onConfirm}>
            {busy ? "Confirming…" : quote.kind === "booking" ? "Book now" : "Confirm"}
          </button>
        ) : (
          <span className="al-pill">{quote.status === "expired" ? "Expired: quote again" : "Confirmed"}</span>
        )}
      </div>
      {error && (
        <p className="al-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Done({ text }: { text: string }) {
  return (
    <p className="al-done al-rise" role="status">
      <CheckIcon width={18} height={18} /> {text}
    </p>
  );
}

/** A search or booking in progress: a bar that fills over the time it takes. */
export function LoadingBar({ label, ms }: { label: string; ms: number }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setGo(true));

    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="al-loading" role="status" aria-live="polite">
      <span className="al-loading-label">{label}…</span>
      <span className="al-loading-track">
        <span className="al-loading-fill" style={{ width: go ? "96%" : "4%", transitionDuration: `${ms}ms` }} />
      </span>
    </div>
  );
}
