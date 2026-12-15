// The Manage tab: open a booking by code and last name, then bags, upgrade
// or meal, each quoted first and confirmed.
import { useEffect, useRef, useState } from "react";
import { cabinLabel, MEAL_LABEL, money } from "../shared/format.ts";
import { type Booking, MAX_BAGS, type Meal, MEALS, type Segment } from "../shared/types.ts";
import type { Act } from "./book.tsx";
import type { Screen } from "./screen.ts";
import { CheckIcon, CrossIcon } from "./icons.tsx";
import { Picker } from "./picker.tsx";
import { Done, FlightLine, QuoteCard, Section } from "./ui.tsx";

interface Props {
  screen: Screen;
  act: Act;
  lookup: { code: string; lastName: string };
  setLookup: (l: { code: string; lastName: string }) => void;
  busy: boolean;
  error: string | null;
}

export function segmentPill(s: Segment) {
  switch (s.status) {
    case "cancelled":
      return <span className="al-pill is-bad">
          <CrossIcon width={14} height={14} /> Cancelled
        </span>;
    case "flown":
      return <span className="al-pill">Flown</span>;
    case "replaced":
      return <span className="al-pill">Replaced</span>;
    default:
      return <span className="al-pill is-ok">
          <CheckIcon width={14} height={14} /> Confirmed
        </span>;
  }
}

export function bookingPill(b: Booking) {
  return b.status === "disrupted" ? (
    <span className="al-pill is-bad">Flight cancelled</span>
  ) : b.status === "flown" ? (
    <span className="al-pill">Trip completed</span>
  ) : (
    <span className="al-pill is-ok">
          <CheckIcon width={14} height={14} /> Confirmed
        </span>
  );
}

/** How long after the last tap on a stepper the change is quoted. */
const BAG_TAP_SETTLE_MS = 800;

export function Manage({ screen, act, lookup, setLookup, busy, error }: Props) {
  const b = screen.booking;
  const quote = screen.quote && ["bags", "upgrade", "meal"].includes(screen.quote.kind) ? screen.quote : null;
  const who = b ? { booking_code: b.code, last_name: b.lastName } : null;
  const changeable = b && b.status !== "flown" && b.segments.some((s) => s.status === "confirmed");
  // Bags are counted on screen as the traveler taps; one quote follows once they stop (never one per tap).
  const [want, setWant] = useState<Record<string, number>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setWant({}), [b?.code, b?.version]);
  const tapBags = (paxId: string, booked: number, next: number) => {
    setWant((w) => ({ ...w, [paxId]: next }));
    if (timer.current) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      if (next !== booked) {
        void act("quote_bags", { ...who, passenger_id: paxId, bags: next });
      }
    }, BAG_TAP_SETTLE_MS);
  };

  return (
    <div className="al-stack">
      <Section title="Find your booking" subtitle="Your booking code and the last name of a traveler on it.">
        <form
          className="al-lookup"
          onSubmit={(e) => {
            e.preventDefault();
            void act("find_booking", { booking_code: lookup.code, last_name: lookup.lastName });
          }}
        >
          <label>
            <span>Booking code</span>
            <input
              className="al-code-input"
              value={lookup.code}
              maxLength={8}
              placeholder="K7M2QX"
              autoComplete="off"
              onChange={(e) => setLookup({ ...lookup, code: e.target.value.toUpperCase() })}
              required
            />
          </label>
          <label>
            <span>Last name</span>
            <input value={lookup.lastName} maxLength={40} placeholder="Reed" onChange={(e) => setLookup({ ...lookup, lastName: e.target.value })} required />
          </label>
          <button type="submit" className="al-btn is-dark is-big" disabled={busy}>
            Find booking
          </button>
        </form>
        {!b && error && <p className="al-error" role="alert">{error}</p>}
      </Section>

      {b && (
        <Section
          title={`Booking ${b.code}`}
          subtitle={`${b.passengers.map((p) => `${p.firstName} ${p.lastName}`).join(", ")} · paid ${money(b.totalPaidCents)}`}
          right={bookingPill(b)}
          tone={b.status === "disrupted" ? "bad" : undefined}
        >
          <div className="al-list">
            {b.segments
              .filter((s) => s.status !== "replaced")
              .map((s) => (
                <div key={s.segmentId} className={`al-segment${s.status === "cancelled" ? " is-bad" : ""}`}>
                  <FlightLine flight={s.flight} cabin={s.cabin} extra={segmentPill(s)} />
                  <div className="al-segment-foot">
                    <span className="al-small al-muted">
                      {s.direction === "outbound" ? "Outbound" : "Return"} · Seats{" "}
                      {b.passengers.map((p) => `${p.firstName} ${s.seats[p.paxId] ?? "—"}`).join(", ")}
                    </span>
                    {s.status === "confirmed" && s.cabin === "economy" && (
                      <button type="button" className="al-btn" disabled={busy} onClick={() => act("quote_upgrade", { ...who, segment_id: s.segmentId })}>
                        Upgrade to Business
                      </button>
                    )}
                    {s.status === "cancelled" && (
                      <button type="button" className="al-btn is-dark" disabled={busy} onClick={() => act("rebooking_options", { ...who, segment_id: s.segmentId })}>
                        Find a new flight
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>

          <table className="al-pax">
            <thead>
              <tr>
                <th>Traveler</th>
                <th>Checked bags</th>
                <th>Meal</th>
              </tr>
            </thead>
            <tbody>
              {b.passengers.map((p) => (
                <tr key={p.paxId}>
                  <td className="al-strong">
                    {p.firstName} {p.lastName}
                    {p.type !== "adult" && <span className="al-pax-type">{p.type === "child" ? "Child" : "Infant, on a lap"}</span>}
                  </td>
                  <td>
                    <div className="al-stepper">
                      <button
                        type="button"
                        aria-label={`Fewer bags for ${p.firstName}`}
                        title="Bags already bought aren't refundable"
                        disabled={!changeable || busy || (want[p.paxId] ?? p.bags) <= p.bags}
                        onClick={() => tapBags(p.paxId, p.bags, (want[p.paxId] ?? p.bags) - 1)}
                      >
                        −
                      </button>
                      <b>{want[p.paxId] ?? p.bags}</b>
                      <button
                        type="button"
                        aria-label={`More bags for ${p.firstName}`}
                        disabled={!changeable || busy || (want[p.paxId] ?? p.bags) >= MAX_BAGS}
                        onClick={() => tapBags(p.paxId, p.bags, (want[p.paxId] ?? p.bags) + 1)}
                      >
                        +
                      </button>
                    </div>
                  </td>
                  <td>
                    <Picker
                      variant="inline"
                      ariaLabel={`Meal for ${p.firstName}`}
                      value={p.meal}
                      options={MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m], disabled: !changeable || busy }))}
                      onChange={(m) => act("quote_meal", { ...who, passenger_id: p.paxId, meal: m as Meal })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="al-small al-muted">
            {cabinLabel("economy")} includes no checked bags ($45 per bag per flight). Business includes two.
          </p>
          {!quote && error && <p className="al-error" role="alert">{error}</p>}
        </Section>
      )}

      {quote && <QuoteCard quote={quote} busy={busy} error={error} onConfirm={() => act("confirm", { quote_id: quote.quoteId })} />}
      {screen.done && screen.tab === "manage" && <Done text={screen.done} />}
    </div>
  );
}
