// The Book tab, as steps that replace each other, so nothing needs long scrolling:
//   search bar (always on top) → flights (outbound, then return) → trip (seats
//   and names) → review → booked. After booking the flights are locked: only
//   "Book another trip" starts again.
import { useEffect, useRef, useState } from "react";
import { AIRPORTS } from "../fixtures/airports.ts";
import { city, longDate, money, shortDate } from "../shared/format.ts";
import { type Party, partyFare, partyLabel, seatedCount } from "../shared/fares.ts";
import type { AirportCode, Booking, Cabin, Flight } from "../shared/types.ts";
import { type ActionName, runAction } from "./api.ts";
import { DateField } from "./date-field.tsx";
import { Picker, type PickerOption } from "./picker.tsx";
import { TravelersField } from "./travelers-field.tsx";
import { CabinIcon, CheckIcon, ChevronLeft, ChevronRight, HeadsetIcon, PlaneIcon, SeatIcon, SwapIcon, UserIcon } from "./icons.tsx";
import { EMPTY, findFlight, formArgs, missingDetails, type Screen, type SearchForm } from "./screen.ts";
import { TravelersForm } from "./travelers-form.tsx";
import { ExtrasPanel, extrasCost } from "./extras.tsx";
import { FlightCard, FlightLine, QuoteCard, SeatMapView } from "./ui.tsx";

export type Act = (name: ActionName, args: Record<string, unknown>) => Promise<boolean>;

interface Props {
  screen: Screen;
  setScreen: (f: (s: Screen) => Screen) => void;
  act: Act;
  tell: (what: Record<string, unknown>) => void;
  fail: (message: string) => void;
  onManage: (b: Booking) => void;
  onSupport: (b: Booking) => void;
  today: string;
  busy: boolean;
  error: string | null;
}

/** Every airport, with the other end of the route greyed out. */
const airportOptions = (other: AirportCode): PickerOption<AirportCode>[] =>
  AIRPORTS.map((a) => ({ value: a.code, label: a.city, sub: `${a.name}, ${a.country}`, tag: a.code, disabled: a.code === other }));

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);

  return d.toISOString().slice(0, 10);
};

export function Book({ screen, setScreen, act, tell, fail, onManage, onSupport, today, busy, error }: Props) {
  const search = screen.search;
  const [form, setFormState] = useState<SearchForm>({
    from: "LHR" as AirportCode,
    to: "JFK" as AirportCode,
    roundTrip: false,
    date: addDays(today, 7),
    returnDate: "",
    party: { adults: 1, children: 0, infants: 0 } as Party,
    cabin: "economy" as Cabin,
  });
  /** The traveler changed the search bar: the agent reads it (search_form) until it's searched. */
  const setForm = (f: SearchForm) => {
    setFormState(f);
    setScreen((s) => ({ ...s, searchForm: f }));
  };
  // When the assistant searches, the search bar shows what it searched for.
  useEffect(() => {
    if (search) {
      setFormState({
        from: search.from,
        to: search.to,
        roundTrip: Boolean(search.returnDate),
        date: search.date,
        returnDate: search.returnDate ?? "",
        party: search.party,
        cabin: search.cabin,
      });
    }
  }, [search]);

  const quote = screen.quote?.kind === "booking" ? screen.quote : null;
  // The quote's own flights win when the assistant quoted something not in the latest results.
  const out = findFlight(screen, screen.selection.outbound) ?? quote?.preview?.flights[0] ?? null;
  const back = findFlight(screen, screen.selection.return) ?? quote?.preview?.flights[1] ?? null;
  const roundTrip = Boolean(search?.return) || Boolean(quote?.preview?.flights[1]);
  // Seated travelers (adults and children); infants sit on a lap.
  const previewParty: Party | null = quote?.preview
    ? {
        adults: quote.preview.passengers.filter((p) => p.type === "adult").length,
        children: quote.preview.passengers.filter((p) => p.type === "child").length,
        infants: quote.preview.passengers.filter((p) => p.type === "infant").length,
      }
    : null;
  const party: Party = previewParty ?? search?.party ?? { adults: 1, children: 0, infants: 0 };
  const pax = seatedCount(party);
  const cabin: Cabin = quote?.preview?.cabin ?? search?.cabin ?? "economy";
  const flightsChosen = Boolean(out && (!roundTrip || back));
  const step = screen.booked ? "booked" : flightsChosen && screen.bookView === "extras" ? "extras" : flightsChosen && screen.bookView === "trip" ? "trip" : "results";
  // Which list the results show: the return once the outbound is picked.
  const leg = screen.leg;
  const setLeg = (l: "outbound" | "return") =>
    setScreen((s) => (s.leg === l ? s : { ...s, leg: l, returnShownAt: l === "return" ? Date.now() : s.returnShownAt }));
  /** Phones: the search form folds into a summary once there are results. */
  const [editing, setEditing] = useState(false);
  useEffect(() => setEditing(false), [search]);
  // However the outbound got picked (a tap, or the assistant by voice), a round trip moves on to the return list.
  const pickedOut = screen.selection.outbound;
  const pickedBack = screen.selection.return;
  useEffect(() => {
    if (search?.return) {
      setLeg(pickedOut && !pickedBack ? "return" : "outbound");
    }
  }, [pickedOut, pickedBack, search]);

  /**
   * The traveler finished typing in a field (it lost focus): an event, since the assistant may have
   * asked for it and should answer. The form's content is in the state (traveler_N), sent first.
   */
  const lastTold = useRef("");
  const latest = useRef(screen);
  latest.current = screen;
  const namesTyped = () => {
    const now = latest.current;
    if (now.namesBy?.who !== "traveler") {
      return;
    }
    const key = JSON.stringify([now.names, now.contact]);
    if (key !== lastTold.current) {
      lastTold.current = key;
      tell({ typed: "filled in the traveler form" });
    }
  };

  const pick = (which: "outbound" | "return", f: Flight, option: number) => {
    setScreen((s) => {
      const selection = { ...s.selection, [which]: f.flightId };
      const complete = Boolean(selection.outbound && (!s.search?.return || selection.return));

      return { ...s, selection, bookView: complete ? "trip" : "results", quote: s.quote?.kind === "booking" ? null : s.quote };
    });
    tell({ tapped: `picked ${which} flight`, option, flight_id: f.flightId });
  };

  /** Back to an earlier step: the review (if any) is dropped. The assistant sees it in the state. */
  const goBack = (to: "results" | "trip" | "extras") => {
    setScreen((s) => ({ ...s, bookView: to, quote: s.quote?.kind === "booking" ? null : s.quote }));
    if (to === "results") {
      setLeg("outbound");
    }
  };

  const toggleSeat = (flightId: string, seat: string) => {
    setScreen((s) => {
      const current = s.seats[flightId] ?? [];
      const next = current.includes(seat) ? current.filter((x) => x !== seat) : [...current, seat].slice(-pax);
      if (next.length === pax && !current.includes(seat)) {
        tell({ tapped: pax > 1 ? "picked seats" : "picked a seat", flight_id: flightId, seats: next });
      }

      return { ...s, seats: { ...s.seats, [flightId]: next }, quote: s.quote?.kind === "booking" ? null : s.quote };
    });
  };

  /** From the travelers form to the extras, once the form is complete. */
  const [triedContinue, setTriedContinue] = useState(false);
  const toExtras = () => {
    const missing = missingDetails(screen, today);
    if (missing.length) {
      setTriedContinue(true);
      fail(`Still needed: ${missing.join("; ")}.`);

      return;
    }
    setScreen((s) => ({ ...s, bookView: "extras", extrasShown: true }));
    tell({ tapped: "continued to seats and extras" });
  };

  const review = () => {
    const missing = missingDetails(screen, today);
    if (missing.length) {
      fail(`Still needed: ${missing.join("; ")}.`);

      return;
    }
    const seats = [out, back]
      .filter((f) => f && (screen.seats[f.flightId]?.length ?? 0) === pax)
      .map((f) => ({ flight_id: f!.flightId, seats: screen.seats[f!.flightId] }));
    void act("quote_booking", {
      outbound_flight_id: out!.flightId,
      ...(back ? { return_flight_id: back.flightId } : {}),
      cabin,
      ...formArgs(screen),
      ...(seats.length ? { seats } : {}),
    });
  };

  const submitSearch = () => {
    if (form.from === form.to) {
      fail("Pick two different airports.");

      return;
    }
    if (form.roundTrip && !form.returnDate) {
      fail("Pick a return date, or switch to One way.");

      return;
    }
    void act("search_flights", {
      from: form.from,
      to: form.to,
      date: form.date,
      ...(form.roundTrip ? { return_date: form.returnDate } : {}),
      adults: form.party.adults,
      children: form.party.children,
      infants: form.party.infants,
      cabin: form.cabin,
    });
  };

  /** Tags like the big flight sites: the cheapest and the one that lands first. */
  const tagsFor = (list: Flight[]) => {
    const ok = list.filter((f) => f.status === "scheduled" && f.seatsLeft[search!.cabin] >= pax);
    const cheapest = ok.reduce<Flight | null>((a, f) => (!a || f.fares[search!.cabin] < a.fares[search!.cabin] ? f : a), null);
    const first = ok.reduce<Flight | null>((a, f) => (!a || f.arriveUtc < a.arriveUtc ? f : a), null);

    return (f: Flight) => (f === cheapest ? { text: "Cheapest", tone: "ok" as const } : f === first ? { text: "Lands first", tone: "brand" as const } : undefined);
  };

  // The trip step opens on the seat map of the first flight, so the left side is never empty.
  useEffect(() => {
    if (step === "extras" && out && !quote && !(screen.seatMap && [out.flightId, back?.flightId].includes(screen.seatMap.map.flightId))) {
      void runAction("seat_map", { flight_id: out.flightId, cabin, passengers: pax }).then(
        (r) => setScreen((s) => ({ ...s, seatMap: r.result.show })),
        () => {},
      );
    }
  }, [step, out?.flightId]);

  const returnBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (leg === "return") {
      returnBox.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [leg]);
  const total = out ? partyFare(out, cabin, party) + (back ? partyFare(back, cabin, party) : 0) : 0;
  // Every flight of the trip: a connection's legs each have their own seats.
  const seatFlights = [out, back].filter((f): f is Flight => Boolean(f)).flatMap((f) => f.legs ?? [f]);
  const mapFlight = screen.seatMap && seatFlights.some((f) => f.flightId === screen.seatMap!.map.flightId) ? screen.seatMap : null;
  const extraCost = extrasCost(screen, cabin, seatFlights.length);

  return (
    <div className="al-book">
      {/* ── Search bar (on phones, a one-line summary once there are results) ── */}
      {search && !editing && (
        <button type="button" className="al-search-summary" onClick={() => setEditing(true)}>
          <span className="al-grow">
            <b>
              {city(search.from)} → {city(search.to)}
            </b>
            <span>
              {shortDate(search.date)}
              {search.returnDate ? ` – ${shortDate(search.returnDate)}` : ""} · {partyLabel(search.party)} · {search.cabin === "business" ? "Business" : "Economy"}
            </span>
          </span>
          <span className="al-link">Edit</span>
        </button>
      )}
      <form
        className={`al-searchbar${search && !editing ? " is-collapsible" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          submitSearch();
        }}
      >
        <div className="al-searchbar-top">
          <div className="al-segmented is-onblue" role="radiogroup" aria-label="Trip type">
            {[false, true].map((rt) => (
              <button key={String(rt)} type="button" role="radio" aria-checked={form.roundTrip === rt} className={form.roundTrip === rt ? "is-on" : ""} onClick={() => setForm({ ...form, roundTrip: rt, returnDate: rt ? form.returnDate || addDays(form.date, 7) : "" })}>
                {rt ? "Return" : "One way"}
              </button>
            ))}
          </div>
          <TravelersField
            party={form.party}
            cabin={form.cabin}
            onChange={(party) => setForm({ ...form, party })}
            onCabin={(cabin) => setForm({ ...form, cabin })}
          />
        </div>
        <div className="al-searchbar-row">
          <div className="al-route">
            <Picker label={`From · ${form.from}`} ariaLabel="From" value={form.from} options={airportOptions(form.to)} onChange={(v) => setForm({ ...form, from: v })} searchable />
            <button type="button" className="al-swap" aria-label="Swap airports" title="Swap" onClick={() => setForm({ ...form, from: form.to, to: form.from })}>
              <SwapIcon />
            </button>
            <Picker label={`To · ${form.to}`} ariaLabel="To" value={form.to} options={airportOptions(form.from)} onChange={(v) => setForm({ ...form, to: v })} searchable />
          </div>
          <DateField
            roundTrip={form.roundTrip}
            date={form.date}
            returnDate={form.returnDate}
            min={today}
            max={addDays(today, 60)}
            onChange={(date, returnDate) => setForm({ ...form, date, returnDate })}
          />
          <button type="submit" className="al-btn is-cta is-big al-search-go" disabled={busy}>
            Search
          </button>
        </div>
      </form>
      {search && step !== "booked" && (
        <nav className="al-steps" aria-label="Booking steps">
          {(
            [
              { n: 1, label: "Flights", on: step === "results", back: () => goBack("results") },
              { n: 2, label: "Travelers", on: step === "trip", back: () => goBack("trip") },
              { n: 3, label: "Extras", on: step === "extras" && !quote, back: () => goBack("extras") },
              { n: 4, label: "Review", on: step === "extras" && Boolean(quote), back: () => {} },
            ] as const
          ).map((x, i, all) => {
            const at = all.findIndex((y) => y.on);
            const done = i < at;

            return (
              <span key={x.n} style={{ display: "contents" }}>
                {i > 0 && <ChevronRight width={16} height={16} />}
                <button type="button" className={x.on ? "is-on" : done ? "is-done" : ""} disabled={!done || busy} aria-current={x.on ? "step" : undefined} onClick={x.back}>
                  <b>{done ? <CheckIcon width={13} height={13} /> : x.n}</b>
                  {x.label}
                </button>
              </span>
            );
          })}
        </nav>
      )}

      {error && step === "results" && (
        <p className="al-error" role="alert">
          {error}
        </p>
      )}

      {/* ── Prices day by day (compare_days): tap a day to see its flights ── */}
      {screen.days && step === "results" && (
        <section className="al-days al-rise" aria-label="Prices by day">
          <span className="al-days-title">
            {city(screen.days.from)} → {city(screen.days.to)} · cheapest per day
          </span>
          <div className="al-days-row">
            {(() => {
              const prices = screen.days.days.map((d) => d.cheapestCents).filter((c): c is number => c !== null);
              const min = Math.min(...prices);

              return screen.days.days.map((d) => (
                <button
                  key={d.date}
                  type="button"
                  className={`al-day${search?.date === d.date ? " is-on" : ""}${d.cheapestCents === min ? " is-best" : ""}`}
                  disabled={d.cheapestCents === null || busy}
                  onClick={() =>
                    act("search_flights", {
                      from: screen.days!.from,
                      to: screen.days!.to,
                      date: d.date,
                      adults: screen.days!.party.adults,
                      children: screen.days!.party.children,
                      infants: screen.days!.party.infants,
                      cabin: screen.days!.cabin,
                    })
                  }
                >
                  <span>{shortDate(d.date)}</span>
                  <b>{d.cheapestCents === null ? "–" : money(d.cheapestCents)}</b>
                </button>
              ));
            })()}
          </div>
        </section>
      )}

      {/* ── Flights ── */}
      {step === "results" && search && (
        <section className="al-section al-rise">
          {/* Outbound: the list until one is picked, then just the pick (with a way to change it). */}
          <header className="al-step-head">
            <div>
              <h2>
                {roundTrip && <span className="al-leg-badge">1</span>}
                {city(search.from)} → {city(search.to)}
              </h2>
              <p className="al-muted">
                {longDate(search.date)} · {partyLabel(party)} · {search.cabin === "business" ? "Business" : "Economy"}
              </p>
            </div>
            {roundTrip && out && leg === "return" && (
              <button type="button" className="al-link" onClick={() => setLeg("outbound")}>
                Change
              </button>
            )}
          </header>
          {(() => {
            const all = search.outbound;
            const shown = roundTrip && out && leg === "return" ? all.filter((f) => f.flightId === out.flightId) : all;

            return all.length ? (
              <div className="al-list">
                {shown.map((f) => (
                  <FlightCard
                    key={f.flightId}
                    tag={tagsFor(all)(f)}
                    flight={f}
                    option={all.indexOf(f) + 1}
                    cabin={search.cabin}
                    passengers={pax}
                    totalCents={partyFare(f, search.cabin, party)}
                    selected={screen.selection.outbound === f.flightId}
                    pointAs={`${roundTrip ? "outbound " : ""}option ${all.indexOf(f) + 1}`}
                    onSelect={() => pick("outbound", f, all.indexOf(f) + 1)}
                  />
                ))}
              </div>
            ) : (
              <p className="al-empty">No more flights that day. Try the next day.</p>
            );
          })()}

          {/* Return: on the same screen, below. */}
          {roundTrip && search.return && (
            <div className={`al-return${out ? "" : " is-waiting"}`} ref={returnBox}>
              <header className="al-step-head">
                <div>
                  <h2>
                    <span className="al-leg-badge">2</span>
                    {city(search.to)} → {city(search.from)}
                  </h2>
                  <p className="al-muted">{longDate(search.returnDate!)}{out ? "" : " · pick your outbound flight first"}</p>
                </div>
              </header>
              {search.return.length ? (
                <div className="al-list">
                  {search.return.map((f, i, all) => (
                    <FlightCard
                      key={f.flightId}
                      tag={tagsFor(all)(f)}
                      flight={f}
                      option={i + 1}
                      cabin={search.cabin}
                      passengers={pax}
                      totalCents={partyFare(f, search.cabin, party)}
                      selected={screen.selection.return === f.flightId}
                      pointAs={`return option ${i + 1}`}
                      onSelect={() => pick("return", f, i + 1)}
                    />
                  ))}
                </div>
              ) : (
                <p className="al-empty">No return flights that day. Try another day.</p>
              )}
            </div>
          )}
          {out && (!roundTrip || back) && (
            <div className="al-actions">
              <button type="button" className="al-btn is-cta is-big" onClick={() => setScreen((s) => ({ ...s, bookView: "trip" }))}>
                Continue
              </button>
            </div>
          )}
        </section>
      )}
      {step === "results" && !search && (
        <div className="al-hello al-rise">
          <h2>Where to next?</h2>
          <p>Search above, or just tell Skye where you'd like to go.</p>
        </div>
      )}

      {/* ── Travelers: one form for everyone and the contact ── */}
      {step === "trip" && out && (
        <section className="al-section al-rise">
          <header className="al-step-head">
            <div>
              <h2>Who's flying</h2>
              <p className="al-muted">
                {seatFlights.map((f) => `${city(f.from)} → ${city(f.to)}, ${shortDate(f.date)}`).join(" · ")} · {partyLabel(party)} · {cabin === "business" ? "Business" : "Economy"}
              </p>
            </div>
            <button type="button" className="al-link" onClick={() => goBack("results")}>
              <ChevronLeft width={18} height={18} /> Change flights
            </button>
          </header>
          <TravelersForm screen={screen} setScreen={setScreen} onTyped={namesTyped} today={today} showRequired={triedContinue} />
          <div className="al-continue">
            <div>
              <span className="al-muted">{seatFlights.length > 1 ? "Round trip" : "One way"}, {partyLabel(party)}</span>
              <span className="al-price">{money(total)}</span>
            </div>
            <button type="button" className="al-btn is-cta is-big" disabled={busy} onClick={toExtras}>
              Continue to extras
            </button>
          </div>
          {error && (
            <p className="al-error" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      {/* ── Extras: seats, meals, bags, insurance; then the review ── */}
      {step === "extras" && out && (
        <section className="al-section al-rise">
          <header className="al-step-head">
            <div>
              <h2>{quote ? "Review your trip" : "Seats and extras"}</h2>
              <p className="al-muted">
                {partyLabel(party)} · {cabin === "business" ? "Business" : "Economy"} · {money(total + extraCost.bags + extraCost.insurance)} total
              </p>
            </div>
            {!quote && (
              <button type="button" className="al-link" onClick={() => goBack("trip")}>
                <ChevronLeft width={18} height={18} /> Travelers
              </button>
            )}
          </header>
          <div className="al-trip">
            <div className="al-trip-seats">
              <div className="al-seat-tabs">
                {seatFlights.map((f) => (
                  <button
                    key={f.flightId}
                    type="button"
                    className={`al-chip${mapFlight?.map.flightId === f.flightId ? " is-on" : ""}`}
                    disabled={Boolean(quote)}
                    onClick={() => act("seat_map", { flight_id: f.flightId, cabin, passengers: pax })}
                  >
                    {f.number} · {screen.seats[f.flightId]?.join(", ") || (pax > 1 ? "Choose seats" : "Choose a seat")}
                  </button>
                ))}
              </div>
              {mapFlight ? (
                <SeatMapView
                  map={mapFlight.map}
                  cabin={mapFlight.cabin}
                  picked={screen.seats[mapFlight.map.flightId] ?? []}
                  suggestions={pax > 1 ? mapFlight.suggestions : []}
                  onPick={quote ? undefined : (seat) => toggleSeat(mapFlight.map.flightId, seat)}
                />
              ) : (
                <div className="al-trip-flights">
                  {seatFlights.map((f) => (
                    <FlightLine key={f.flightId} flight={f} cabin={cabin} />
                  ))}
                </div>
              )}
              <p className="al-small al-muted">{pax > 1 ? "Seats are free to choose. Otherwise you sit side by side." : "Seats are free to choose. Otherwise we pick a good one."}</p>
            </div>
            <div className="al-trip-side">
              {quote ? (
                <QuoteCard quote={quote} busy={busy} error={error} onConfirm={() => act("confirm", { quote_id: quote.quoteId })} onEdit={quote.status === "open" ? () => goBack("extras") : undefined} />
              ) : (
                <>
                  <ExtrasPanel screen={screen} setScreen={setScreen} cabin={cabin} />
                  <div className="al-price-box">
                    <div className="al-price-row">
                      <span className="al-muted">Fares</span>
                      <span>{money(total)}</span>
                    </div>
                    {extraCost.bags > 0 && (
                      <div className="al-price-row">
                        <span className="al-muted">Extra bags</span>
                        <span>{money(extraCost.bags)}</span>
                      </div>
                    )}
                    {extraCost.insurance > 0 && (
                      <div className="al-price-row">
                        <span className="al-muted">Travel insurance</span>
                        <span>{money(extraCost.insurance)}</span>
                      </div>
                    )}
                    <div className="al-price-row">
                      <span className="al-muted">Total</span>
                      <span className="al-price">{money(total + extraCost.bags + extraCost.insurance)}</span>
                    </div>
                    <button type="button" className="al-btn is-cta is-big al-wide" disabled={busy} onClick={review}>
                      Review trip
                    </button>
                  </div>
                  {error && (
                    <p className="al-error" role="alert">
                      {error}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ── Booked: locked, start again explicitly ── */}
      {step === "booked" && screen.booked && (
        <section className="al-pass al-rise" role="status">
          <header className="al-pass-head">
            <span className="al-pass-ok">
              <CheckIcon width={22} height={22} />
            </span>
            <div className="al-grow">
              <h2>You're booked</h2>
              <p className="al-muted">Manage it any time with the booking code and your last name.</p>
            </div>
            <div className="al-pass-code">
              <span>Booking code</span>
              <b>{screen.booked.code}</b>
            </div>
          </header>
          {screen.booked.segments.map((s) => (
            <div key={s.segmentId} className="al-pass-leg">
              <div className="al-pass-route">
                <span className="al-pass-dir">{s.direction === "outbound" ? "Outbound" : "Return"}</span>
                <div className="al-pass-end">
                  <b>{s.flight.from}</b>
                  <span>{s.flight.depart}</span>
                  <small>{city(s.flight.from)}</small>
                </div>
                <div className="al-pass-line">
                  <PlaneIcon width={20} height={20} />
                  <small>{shortDate(s.flight.date)}</small>
                </div>
                <div className="al-pass-end is-right">
                  <b>{s.flight.to}</b>
                  <span>
                    {s.flight.arrive}
                    {s.flight.arriveDate !== s.flight.date && <sup className="al-bad">+1</sup>}
                  </span>
                  <small>{city(s.flight.to)}</small>
                </div>
              </div>
              <dl className="al-pass-facts">
                <div>
                  <dt>
                    <PlaneIcon width={14} height={14} /> Flight
                  </dt>
                  <dd>{s.flight.number}</dd>
                </div>
                <div>
                  <dt>
                    <SeatIcon width={14} height={14} /> Seats
                  </dt>
                  <dd>{Object.values(s.seats).join(", ")}</dd>
                </div>
                <div>
                  <dt>
                    <CabinIcon width={14} height={14} /> Cabin
                  </dt>
                  <dd>{s.cabin === "business" ? "Business" : "Economy"}</dd>
                </div>
                <div>
                  <dt>
                    <UserIcon width={14} height={14} /> Travelers
                  </dt>
                  <dd>{screen.booked!.passengers.map((p) => p.firstName).join(", ")}</dd>
                </div>
              </dl>
            </div>
          ))}
          <footer className="al-pass-actions">
            <button type="button" className="al-btn is-brand is-big" onClick={() => onManage(screen.booked!)}>
              Manage booking
            </button>
            <button type="button" className="al-btn is-big" onClick={() => onSupport(screen.booked!)}>
              <HeadsetIcon width={18} height={18} /> Get support
            </button>
            <button
              type="button"
              className="al-link al-pass-again"
              onClick={() =>
                setScreen((s) => ({ ...s, search: null, selection: EMPTY.selection, seatMap: null, seats: {}, names: [], quote: null, booked: null, bookView: "results", done: null }))
              }
            >
              Book another trip
            </button>
          </footer>
        </section>
      )}
    </div>
  );
}
