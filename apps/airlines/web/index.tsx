// Airlines frontend, rendered at /airlines/: Soniox Air's app with its two agents,
// the assistant (Skye) and the support agent (Alex).
//   Left: the app, in three tabs: Book, Manage, Support (where a support call shows).
//   Right: the side panel: the assistant, or the support agent in a support chat.
// The agents' tools and the traveler's taps run the same actions on the server and
// change the same screen. The agents see the screen as the app's state
// (web/app-state.ts), always current and silent; events are only for taps that
// may need an answer (a pick, a submit, a confirm) and for airline happenings.
import type { ConversationAppStateContent } from "@soniox/client";
import { defineToolHandlers, type UseConversationReturn, useConversation } from "@soniox/react";
import { useEffect, useRef, useState } from "react";
import { AppHeader, DebugPanel, type InteractionGrant, ShowcaseLoader, showcaseOptions, trackGoal, useConversationTracking } from "../../../shared/react/index.tsx";
import type { Booking, Snapshot, Tab } from "../shared/types.ts";
import { SEED_BOOKINGS } from "../fixtures/seed.ts";
import type { ScreenToolArgs } from "../server/tools/index.ts";
import { type ActionName, ApiError, getState, post, runAction, type ShowByAction } from "./api.ts";
import { Assistant, ASSISTANT_PERSONA, SUPPORT_PERSONA } from "./assistant.tsx";
import { Book } from "./book.tsx";
import { LoadingBar } from "./ui.tsx";
import logoUrl from "./assets/sonioxair-logo.svg";
import markUrl from "./assets/sonioxair-mark.svg";
import { Manage } from "./manage.tsx";
import { appState, type Channel, loadingState, openSection } from "./app-state.ts";
import { PointingContext } from "./pointing.tsx";
import { applyAction, EMPTY, findFlight, formArgs, missingDetails, nextSection, type Progress, type Screen } from "./screen.ts";
import { city, clock12, shortDate } from "../shared/format.ts";
import { dateProblems } from "../shared/traveler-dates.ts";
import { phoneCountryOf } from "../shared/traveler-rules.ts";
import { Support } from "./support.tsx";
import { ringback, ringtone } from "./tones.ts";
import "./styles.css";
import { InteractionToolError } from "@soniox/client";

/** Levenshtein distance, for telling a letter fix from a different name. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }

  return row[b.length];
}

/** Which actions take a moment, and how long (ms, picked at random between min and max). */
const LOADING: Record<string, { label: string; min: number; max: number }> = {
  search_flights: { label: "Searching flights", min: 2200, max: 4800 },
  compare_days: { label: "Comparing prices", min: 2500, max: 5000 },
  quote_booking: { label: "Checking fares and seats", min: 1500, max: 3000 },
  confirm: { label: "Confirming with the airline", min: 2500, max: 5000 },
  rebooking_options: { label: "Finding replacement flights", min: 2000, max: 4000 },
};

type EditableField = ScreenToolArgs["edit_traveler_field"]["field"];
const FIELD_KEY = {
  first_name: "firstName",
  last_name: "lastName",
  nationality: "nationality",
  document_number: "docNumber",
  document_country: "docCountry",
  frequent_flyer: "frequentFlyer",
} as const;

/** One traveler of enter_travelers, as its schema says. */
type Pax = NonNullable<ScreenToolArgs["enter_travelers"]["travelers"]>[number];
/** How long names the assistant put on screen stay there before it may quote them. */
const NAMES_MIN_MS = 4000;
/** How long the return options must be on screen before the assistant may select one. */
const RETURN_MIN_MS = 3000;

const ACTION_NAMES: ActionName[] = [
  "airline_info",
  "search_flights",
  "compare_days",
  "seat_map",
  "choose_seats",
  "quote_booking",
  "find_booking",
  "quote_bags",
  "quote_upgrade",
  "quote_meal",
  "rebooking_options",
  "quote_rebooking",
  "confirm",
];

/** How a tap is described to the agent. */
const TAPPED: Record<ActionName, string> = {
  airline_info: "looked something up",
  search_flights: "searched flights on screen",
  compare_days: "compared days on screen",
  seat_map: "opened the seat map",
  choose_seats: "picked seats",
  quote_booking: "pressed Review trip",
  find_booking: "opened a booking on screen",
  quote_bags: "changed bags on screen",
  quote_upgrade: "asked for an upgrade on screen",
  quote_meal: "changed the meal on screen",
  rebooking_options: "asked for new flights on screen",
  quote_rebooking: "picked a replacement flight on screen",
  confirm: "confirmed on screen",
};

/**
 * Taps that only open something (the seat map) change the screen and nothing else:
 * the agent sees them in the state and says nothing. The rest are something the
 * traveler did that may need an answer, so they go out as events too.
 */
const SILENT_TAPS = new Set<ActionName>(["seat_map", "airline_info"]);

/** Several names at once (`useConversationAppState` for each), from one object whose keys never change. */
function useInteractionStates(omnio: UseConversationReturn<InteractionGrant>, names: Record<string, ConversationAppStateContent>) {
  const key = JSON.stringify(names);
  useEffect(() => {
    for (const [name, content] of Object.entries(names)) {
      omnio.setAppState(name, content);
    }
  }, [omnio.setAppState, key]);
}

const TABS: { id: Tab; label: string }[] = [
  { id: "book", label: "Book" },
  { id: "manage", label: "Manage" },
];

/** The goals: a trip booked, a cancelled flight rebooked, or another change to a booking confirmed. */
function trackConfirmed<N extends ActionName>(name: N, show: ShowByAction[N]): void {
  if (name !== "confirm") return;
  const { kind } = show as ShowByAction["confirm"];
  trackGoal(kind === "booking" ? "trip_booked" : kind === "rebook" ? "flight_rebooked" : "trip_changed");
}

export default function Airlines() {
  const [state, setState] = useState<Snapshot | null>(null);
  const stateRef = useRef<Snapshot | null>(null);
  stateRef.current = state;
  useEffect(() => {
    if (state?.today) {
      setScreen((s) => (s.today === state.today ? s : { ...s, today: state.today }));
    }
  }, [state?.today]);
  const [screen, setScreenState] = useState<Screen>(EMPTY);
  const screenRef = useRef(screen);
  const setScreen = (f: (s: Screen) => Screen) =>
    setScreenState((s) => {
      const next = f(s);
      screenRef.current = next;

      return next;
    });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookup, setLookup] = useState({ code: "", lastName: "" });
  /** The visitor's own booking, shown in the band: one upcoming seeded trip, picked at random on each page load. */
  const [mine] = useState(() => {
    const upcoming = SEED_BOOKINGS.filter((b) => b.segments.every((g) => g.dayOffset > 0));
    const b = upcoming[Math.floor(Math.random() * upcoming.length)];

    return { code: b.code, lastName: b.passengers[0].last };
  });
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = () => getState().then(setState, () => setProblem("Can't reach the Soniox Air system."));
  useEffect(() => {
    void refresh();
  }, []);

  // ── The agents ──────────────────────────────────────────────────────────────

  // Two separate conversations, each with its own memory (chain of resumed
  // interactions): the assistant in the side panel, and the support agent,
  // reached by phone (Call now, Call back, or answering the airline's call) or
  // by chat (in the side panel). Only one is live at a time.
  const supportKind = useRef<"support_call" | "support_answer" | "support_chat">("support_call");
  /** Who the side panel shows: the assistant, or the support agent (a support chat, live or just ended). */
  const [panel, setPanel] = useState<"assistant" | "support">("assistant");
  const omnioRef = useRef<UseConversationReturn<InteractionGrant> | null>(null);
  const phoneRef = useRef<UseConversationReturn<InteractionGrant> | null>(null);
  /** Why the last session of each channel started a new conversation instead of resuming, if it did. */
  const [fresh, setFresh] = useState<Record<Channel, string | null>>({ assistant: null, support: null });
  const liveSession = () => [omnioRef.current, phoneRef.current].find((h) => h?.getState().isLive) ?? null;

  /**
   * The assistant quotes what's on the traveler form, never names of its own: it fills the form first
   * (enter_travelers), and gives the traveler a moment to see it before quoting.
   */
  const fromForm = (args: Record<string, unknown>) => {
    const s = screenRef.current;
    if (!s.names.length || !s.names.some((n) => n.firstName.trim())) {
      throw new InteractionToolError("The traveler form is empty. Fill it with enter_travelers as you hear the details, so the traveler can check them.");
    }
    const missing = missingDetails(s, s.today);
    if (missing.length) {
      throw new InteractionToolError(`The form still needs: ${missing.join("; ")}. Ask for what's missing (or let them type it), and fill it in with enter_travelers.`);
    }
    if (!s.extrasShown) {
      throw new InteractionToolError("Show the seats and extras step first (show_booking_step extras) and offer them: choosing seats and a meal, then extra checked bags and travel insurance, once each and without pushing. Quote after that.");
    }
    if (s.namesBy?.who === "assistant" && Date.now() - s.namesBy.at < NAMES_MIN_MS) {
      throw new InteractionToolError("The traveler hasn't had a moment to check the form. Say the names back in a few words and quote once they agree.");
    }

    return { ...args, ...formArgs(s) };
  };

  /**
   * A real airline's systems take a moment: searches and bookings show a progress bar for a
   * randomized few seconds (the server answers at once; the result waits for the bar).
   * The agents see how far along it is in the `loading` state.
   */
  const [progress, setProgress] = useState<Progress | null>(null);
  const progressRef = useRef<Progress | null>(null);
  const loading = async <T,>(name: string, args: Record<string, unknown>, run: () => Promise<T>): Promise<T> => {
    const spec = LOADING[name];
    if (!spec || (name === "search_flights" && !args.date)) {
      return run();
    }
    const p: Progress = { label: spec.label, start: Date.now(), ms: spec.min + Math.random() * (spec.max - spec.min) };
    progressRef.current = p;
    setProgress(p);
    try {
      const [r] = await Promise.all([run(), new Promise((ok) => setTimeout(ok, p.ms))]);

      return r;
    } finally {
      if (progressRef.current === p) {
        progressRef.current = null;
        setProgress(null);
      }
    }
  };

  /** The form field the assistant last filled or changed: what a spoken correction is most likely about. */
  const lastField = useRef<{ traveler: number; field: EditableField } | null>(null);

  const makeTools = (ref: { current: UseConversationReturn<InteractionGrant> | null }, channel: Channel) => ({
    // The domain actions: the server checks their arguments against the same schemas, so here they pass through.
    ...Object.fromEntries(
      ACTION_NAMES.map((name) => [
        name,
        async (args: Record<string, unknown>) => {
          const r = await loading(name, args, () => runAction(name, name === "quote_booking" && channel === "assistant" ? fromForm(args) : args));
          trackConfirmed(name, r.result.show);
          // On a support call the caller stays on the Support screen.
          setScreen((s) => {
            const next = applyAction(s, name, r.result.show);

            return channel === "support" ? { ...next, tab: "support" } : next;
          });
          setState(r.state);
          setError(null);

          return r.result.say;
        },
      ])
    ),
    // The screen tools run here: their arguments are typed from the zod schemas the agents get.
    ...defineToolHandlers<ScreenToolArgs>({
      select_flights: (args) => {
        const s = screenRef.current;
        if (!s.search) {
          throw new InteractionToolError("There are no search results on screen. Search first.");
        }
        const onScreen = (id: string | undefined, list: { flightId: string }[] | null) => !id || (list ?? []).some((f) => f.flightId === id);
        if (!onScreen(args.outbound_flight_id, s.search.outbound) || !onScreen(args.return_flight_id, s.search.return)) {
          throw new InteractionToolError("That flight isn't in the results on screen. Use a flight_id from the latest search.");
        }
        // The traveler chooses the return from the list on screen: it must have been showing for a moment.
        if (args.return_flight_id && (s.leg !== "return" || !s.returnShownAt || Date.now() - s.returnShownAt < RETURN_MIN_MS)) {
          if (args.outbound_flight_id) {
            setScreen((x) => ({ ...x, tab: "book", bookView: "results", selection: { outbound: args.outbound_flight_id!, return: null }, leg: "return", returnShownAt: Date.now(), booked: null, quote: x.quote?.kind === "booking" ? null : x.quote }));
          }
          throw new InteractionToolError(
            `${args.outbound_flight_id ? "The outbound is selected, and the return options are now on screen. " : "Show the return options first (show_booking_step return_flights). "}The traveler picks the return from that list: tell them the options in a sentence and wait for their choice, unless they already named one; then select it.`,
          );
        }
        const selection = { outbound: args.outbound_flight_id ?? s.selection.outbound, return: args.return_flight_id ?? s.selection.return };
        const complete = Boolean(selection.outbound && (!s.search.return || selection.return));
        const leg = !complete && s.search.return ? ("return" as const) : s.leg;
        setScreen((x) => ({
          ...x,
          tab: "book",
          bookView: complete ? "trip" : "results",
          selection,
          leg,
          returnShownAt: leg === "return" && x.leg !== "return" ? Date.now() : x.returnShownAt,
          booked: null,
          quote: x.quote?.kind === "booking" ? null : x.quote,
        }));
        const line = (id: string | null) => {
          const f = id ? findFlight(screenRef.current, id) ?? [...(s.search!.outbound ?? []), ...(s.search!.return ?? [])].find((x) => x.flightId === id) : null;

          return f ? `${city(f.from)} to ${city(f.to)}, ${shortDate(f.date)} at ${clock12(f.depart)}` : null;
        };

        return {
          selected_on_screen: { outbound: line(selection.outbound), return: line(selection.return) },
          now_on_screen: complete ? "the travelers step (seats and the traveler form)" : "the return options list: let the traveler pick one",
        };
      },
      set_extras: (args) => {
        const s = screenRef.current;
        if (!s.search || !s.selection.outbound || s.bookView === "results" || missingDetails(s, s.today).length) {
          throw new InteractionToolError("Extras come after the travelers form is complete.");
        }
        const i = (args.traveler ?? 0) - 1;
        if ((args.meal !== undefined || args.bags !== undefined) && !s.names[i]) {
          throw new InteractionToolError(`Say which traveler (1 to ${s.names.length}).`);
        }
        if (args.bags && s.names[i]?.type === "infant") {
          throw new InteractionToolError("Infants on a lap have no bag allowance of their own.");
        }
        if (args.meal === "child" && s.names[i]?.type !== "child") {
          throw new InteractionToolError("The child meal is for children.");
        }
        const extras = {
          bags: s.extras.bags.map((b, j) => (j === i && args.bags !== undefined ? args.bags : b)),
          meals: s.extras.meals.map((m, j) => (j === i && args.meal ? args.meal : m)),
          insurance: args.insurance ?? s.extras.insurance,
        };
        setScreen((x) => ({ ...x, tab: "book", bookView: "extras", extrasShown: true, extras, quote: x.quote?.kind === "booking" ? null : x.quote }));

        return { done: "On screen; the extras state shows every traveler's meal and bags." };
      },
      show_booking_step: ({ step, form_section }) => {
        const s = screenRef.current;
        if (!s.search) {
          throw new InteractionToolError("There's no search on screen yet.");
        }
        if (step === "return_flights" && !s.search.return) {
          throw new InteractionToolError("This search is one way: there are no return flights. Search again with a return date.");
        }
        const complete = Boolean(s.selection.outbound && (!s.search.return || s.selection.return));
        if ((step === "travelers" || step === "extras") && !complete) {
          throw new InteractionToolError("Pick the flights first.");
        }
        if (step === "extras" && missingDetails(s, s.today).length) {
          throw new InteractionToolError(`The travelers form isn't complete yet: ${missingDetails(s, s.today).join("; ")}.`);
        }
        if (step === "review" && s.quote?.kind !== "booking") {
          throw new InteractionToolError("There's no review yet: quote the booking first.");
        }
        if (step === "review") {
          return { showing: "review" };
        }
        setScreen((x) => ({
          ...x,
          tab: "book",
          bookView: step === "travelers" ? "trip" : step === "extras" ? "extras" : "results",
          extrasShown: x.extrasShown || step === "extras",
          leg: step === "return_flights" ? "return" : step === "outbound_flights" ? "outbound" : x.leg,
          formTab:
            step === "travelers" && form_section !== undefined
              ? form_section === "contact"
                ? x.names.length
                : Math.max(0, Math.min(x.names.length - 1, form_section - 1))
              : x.formTab,
          returnShownAt: step === "return_flights" && x.leg !== "return" ? Date.now() : x.returnShownAt,
          quote: x.quote?.kind === "booking" ? null : x.quote,
        }));

        return {
          showing: step,
          ...(step === "travelers" ? { open_section: openSection(screenRef.current) } : {}),
          ...(s.quote?.kind === "booking" ? { note: "The review was withdrawn: quote again once they're ready." } : {}),
        };
      },
      enter_travelers: (args) => {
        const s = screenRef.current;
        if (!s.search || !s.selection.outbound || (s.search.return && !s.selection.return)) {
          throw new InteractionToolError("Pick the flights first (both, for a return trip): the traveler form appears once they're chosen.");
        }
        // Each update names its traveler (1, 2, …): a new person goes to their own slot, never over someone else.
        const travelers = new Array(s.names.length) as Pax[]; // sparse: forEach and some skip the empty slots
        for (const t of args.travelers ?? []) {
          const slot = (t.traveler ?? 0) - 1;
          if (!s.names[slot]) {
            throw new InteractionToolError(`There's no traveler ${t.traveler} on the form: it has ${s.names.length} (${s.names.map((n, i) => `${i + 1} ${n.type}${n.firstName ? ` ${n.firstName}` : ""}`).join(", ")}). Nothing was written.`);
          }
          const now = `${s.names[slot].firstName} ${s.names[slot].lastName}`.trim();
          const said = `${t.first_name ?? s.names[slot].firstName} ${t.last_name ?? s.names[slot].lastName}`.trim();
          if (t.first_name && s.names[slot].firstName && !t.replace_person && distance(said.toLowerCase(), now.toLowerCase()) > 2) {
            const free = s.names.findIndex((n) => !n.firstName);
            throw new InteractionToolError(
              `Traveler ${slot + 1} is already ${now}. ${free >= 0 ? `A new person goes in traveler ${free + 1}.` : "Every traveler on the form has a name."} Replace ${now} only if the traveler asked to (replace_person). Nothing was written.`,
            );
          }
          travelers[slot] = t;
        }
        const put = (x: string | undefined, old: string) => (x === undefined ? old : x.trim());
        // Small letter fixes go through edit_traveler_field, which changes exactly those letters.
        travelers.forEach((t, i) => {
          for (const [said, now] of [
            [t.first_name, s.names[i]?.firstName],
            [t.last_name, s.names[i]?.lastName],
          ] as const) {
            if (said && now && said.trim().toLowerCase() !== now.toLowerCase() && distance(said.trim().toLowerCase(), now.toLowerCase()) <= 2) {
              throw new InteractionToolError(`To correct a few letters in "${now}", use edit_traveler_field with just the letters that change. Nothing was written.`);
            }
          }
        });
        const names = s.names.map((n, i) => {
          const t = travelers[i];
          if (!t) {
            return n;
          }

          return {
            ...n,
            firstName: put(t.first_name, n.firstName),
            lastName: put(t.last_name, n.lastName),
            gender: t.gender ?? n.gender,
            birthDate: put(t.date_of_birth, n.birthDate),
            nationality: put(t.nationality, n.nationality),
            docType: t.document?.type ?? n.docType,
            docNumber: put(t.document?.number, n.docNumber),
            docCountry: put(t.document?.country, n.docCountry),
            docExpiry: put(t.document?.expiry, n.docExpiry),
            frequentFlyer: put(t.frequent_flyer, n.frequentFlyer),
          };
        });
        const phone = put(args.contact?.phone, s.contact.phone);
        const contact = { email: put(args.contact?.email, s.contact.email), phone, phoneCountry: args.contact?.phone ? (phoneCountryOf(phone)?.iso ?? "") : s.contact.phoneCountry };
        // Dates are checked as they arrive: a wrong one isn't written, and the assistant hears why at once.
        const trip = { today: stateRef.current?.today ?? new Date().toISOString().slice(0, 10), first: s.search.date, last: s.search.returnDate ?? s.search.date };
        const rejected: string[] = [];
        names.forEach((n, i) => {
          for (const p of dateProblems(n.firstName || `Traveler ${i + 1}`, n, trip)) {
            if (n[p.field] !== s.names[i][p.field]) {
              rejected.push(p.message);
              names[i] = { ...names[i], [p.field]: s.names[i][p.field] };
            }
          }
        });
        travelers.forEach((t, i) => {
          const order: [EditableField, string | undefined][] = [
            ["first_name", t.first_name],
            ["last_name", t.last_name],
            ["nationality", t.nationality],
            ["document_number", t.document?.number],
            ["document_country", t.document?.country],
            ["frequent_flyer", t.frequent_flyer],
          ];
          for (const [field, v] of order) {
            if (v) {
              lastField.current = { traveler: i, field };
            }
          }
        });
        const filled = { ...s, names, contact };
        const next = {
          ...filled,
          tab: "book" as const,
          bookView: "trip" as const,
          formTab: nextSection(filled, filled.today),
          namesBy: { who: "assistant" as const, at: Date.now() },
          quote: s.quote?.kind === "booking" ? null : s.quote,
        };
        setScreen(() => next);
        const missing = missingDetails(next, next.today);

        const t = names[next.formTab];
        const countryHint =
          t && t.nationality && !t.docCountry ? ` For the issuing country, ask whether the document was issued in the country of their nationality (${t.nationality}). If they answer "same", "yes" or "guess", that's a yes: fill that country in and say so; don't refuse.` : "";

        return {
          ...(rejected.length
            ? { not_written: rejected, say_now: "Tell the traveler right away, in plain words, what's wrong with that date (the age it gives versus who they are), and ask for the right one. Compare with any age they told you earlier." }
            : {}),
          next: missing.length
            ? `Still needed, in the order of the fields on screen: ${missing.join("; ")}. Ask for the first one or two, in that order, or let them type it (document numbers are best typed). Never make up part of a date or number.${countryHint}`
            : "Complete. Say the names back in a few words. Once they're happy, show the seats and extras step (show_booking_step extras) and offer seats and a meal, then mention extra bags and travel insurance once.",
        };
      },
      edit_traveler_field: (args) => {
        const s = screenRef.current;
        if (!s.names[args.traveler - 1]) {
          throw new InteractionToolError(`There's no traveler ${args.traveler} on the form.`);
        }
        const label = (t: number, f: EditableField) => `traveler ${t + 1}'s ${f.replace("_", " ")}`;
        const value = (t: number, f: EditableField) => s.names[t]?.[FIELD_KEY[f]] ?? "";
        const has = (t: number, f: EditableField) => value(t, f).toLowerCase().includes(args.find.toLowerCase());
        // Which field the letters are in, decided here rather than by Omnio:
        //   1. the field just discussed, if it has them (a correction is about what was just said);
        //   2. else the field named, if it has them;
        //   3. else the traveler's other name, if only that one has them.
        let i = args.traveler - 1;
        let field = args.field;
        const last = lastField.current;
        if (last && (last.traveler !== i || last.field !== field) && has(last.traveler, last.field)) {
          i = last.traveler;
          field = last.field;
        } else if (!has(i, field) && (field === "first_name" || field === "last_name")) {
          const other = field === "first_name" ? "last_name" : "first_name";
          if (has(i, other)) {
            field = other;
          }
        }
        const key = FIELD_KEY[field];
        const before = value(i, field);
        const at = before.toLowerCase().indexOf(args.find.toLowerCase());
        if (at < 0) {
          const names = field === "first_name" || field === "last_name" ? ` (first name "${value(i, "first_name")}", last name "${value(i, "last_name")}")` : ` ("${before}")`;
          throw new InteractionToolError(`"${args.find}" isn't in ${label(i, field)}${names}. Nothing was changed. Ask which name it's in, in a few words: "Which name has the ${args.find.toUpperCase()}, first or last?"`);
        }
        if (before.toLowerCase().indexOf(args.find.toLowerCase(), at + 1) >= 0) {
          throw new InteractionToolError(`"${args.find}" appears more than once in "${before}". Include a neighbouring letter so it's unique.`);
        }
        // Keep the case of what's replaced: "Vy" → "Vi", not "vi".
        let put = args.replace_with;
        const old = before.slice(at, at + args.find.length);
        if (put && old[0] === old[0].toUpperCase() && old[0] !== old[0].toLowerCase()) {
          put = put[0].toUpperCase() + put.slice(1);
        } else if (put && at > 0) {
          put = put.toLowerCase();
        }
        const after = (before.slice(0, at) + put + before.slice(at + args.find.length)).replace(/\s+/g, " ").trim();
        if (!after) {
          throw new InteractionToolError("That would leave the field empty.");
        }
        lastField.current = { traveler: i, field };
        setScreen((x) => ({
          ...x,
          names: x.names.map((y, j) => (j === i ? { ...y, [key]: after } : y)),
          formTab: i,
          namesBy: { who: "assistant", at: Date.now() },
          quote: x.quote?.kind === "booking" ? null : x.quote,
        }));

        const moved = i !== args.traveler - 1 || field !== args.field;

        return {
          field: label(i, field),
          ...(moved ? { applied_to: `${label(i, field)}, the field that has "${args.find}"${last && last.traveler === i && last.field === field ? " and was just discussed" : ""}, not ${label(args.traveler - 1, args.field)}. Say which name you changed.` } : {}),
          before,
          now: after,
          spelled: after.toUpperCase().split("").join("-"),
          next: "Read the new value back, letter by letter for a name, and ask if it's right now.",
        };
      },
      show_tab: ({ tab }) => {
        if (channel === "support") {
          return { showing: "support", note: "On a phone call the caller stays on the Support screen." };
        }
        setScreen((s) => ({ ...s, tab }));

        return { showing: tab };
      },
      end_call: (_args, call) => {
        // The result goes out at once, so the agent can say goodbye after it; the conversation
        // ends once nothing is being said (call.stopAfterPlayback() would hold the result until the stop).
        call.stopWhenQuiet();

        return { ending: "the conversation ends after your goodbye" };
      },
    }),
  });

  const grantFor = (channel: Channel) => async ({ resume_interaction_id }: { resume_interaction_id: string | null }) => {
    const kind = channel === "assistant" ? "assistant" : supportKind.current === "support_answer" && resume_interaction_id ? "support_call" : supportKind.current;
    const raw = await post<InteractionGrant & { fresh_because: string | null }>("/interactions", { kind, ...(resume_interaction_id ? { dropped: true } : {}), booking: screenRef.current.booking?.code, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    setFresh((f) => ({ ...f, [channel]: raw.fresh_because }));

    return raw;
  };

  const omnio = useConversation<InteractionGrant>({ ...showcaseOptions, microphoneFallback: "text", resumeOnConnectionLost: {}, getGrant: grantFor("assistant"), toolHandlers: makeTools(omnioRef, "assistant") });
  const phone = useConversation<InteractionGrant>({ ...showcaseOptions, microphoneFallback: "text", resumeOnConnectionLost: {}, getGrant: grantFor("support"), toolHandlers: makeTools(phoneRef, "support") });
  useConversationTracking(omnio);
  useConversationTracking(phone);
  omnioRef.current = omnio;
  phoneRef.current = phone;

  // What each agent sees of the page (web/app-state.ts). The support agent sees only the Support screen.
  // While something loads, its progress is re-read every second.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!progress) {
      return;
    }
    const t = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(t);
  }, [progress]);
  const loadingNow = loadingState(progress, Math.max(now, progress?.start ?? 0));
  /** What the traveler's mouse is on (web/pointing.tsx), for "this one". */
  const [pointing, setPointing] = useState<string | null>(null);
  const assistantState = appState(screen, "assistant", pointing);
  const supportState = appState(screen, "support", pointing);
  useInteractionStates(omnio, { ...assistantState, loading: loadingNow });
  useInteractionStates(phone, { ...supportState, loading: loadingNow });

  // For automated checks: the sessions, and the page as the assistant sees it.
  const w = window as unknown as { __airlinesPhone?: UseConversationReturn<InteractionGrant>; __airlines?: unknown };
  w.__airlinesPhone = phone;
  w.__airlines = { omnio, phone, screen: () => ({ ...appState(screenRef.current, "assistant"), loading: loadingState(progressRef.current, Date.now()) }) };
  /** Reconnecting after a dropped connection counts as connecting everywhere on the page. */
  const status = omnio.status === "resuming" ? "connecting" : omnio.status;
  /** Ringing out to support before the line connects counts as connecting everywhere on the page. */
  const [dialingNow, setDialingNow] = useState(false);
  const phoneStatus = (dialingNow && (phone.status === "idle" || phone.status === "ended")) || phone.status === "resuming" ? "connecting" : phone.status;
  const assistantLive = status === "live";
  const phoneLive = phoneStatus === "live";
  const live = assistantLive || phoneLive;
  const anyConnecting = status === "connecting" || phoneStatus === "connecting";
  /** A support call in progress (or ringing out): it shows on the Support screen, and the side panel steps aside. */
  const onCallNow = panel !== "support" && (phoneLive || phoneStatus === "connecting");

  // Once connected: this is the conversation to resume next time. (How it started, the channel and the date are in its `session` state, from the server.)
  const announced = useRef<Record<Channel, string | null>>({ assistant: null, support: null });
  const announce = (h: UseConversationReturn<InteractionGrant>, channel: Channel) => {
    const id = h.interactionId;
    if (h.status === "live" && id && announced.current[channel] !== id) {
      announced.current[channel] = id;
      void post("/conversation/connected", { interaction_id: id, channel }).then(refresh, () => {});
      if (starter.current?.channel === channel) {
        void h.sendUserText(starter.current.text);
        starter.current = null;
      }
    }
  };
  useEffect(() => announce(omnio, "assistant"), [status, omnio.interactionId]);
  useEffect(() => announce(phone, "support"), [phoneStatus, phone.interactionId]);

  /**
   * Tell the live agent (the assistant, or the support agent on a call or chat)
   * something the traveler did that may need an answer. What the screen shows
   * now is in the state, sent before the event. A tap that answers the agent
   * cuts it off first, as speaking up would: an event alone doesn't stop its
   * speech, so it would finish asking a question already answered.
   */
  const tell = (what: Record<string, unknown>) => {
    const h = liveSession();
    if (h) {
      void h.stopAgentOutput();
      void h.sendEvent("user", what);
    }
  };

  /** A starter prompt tapped before the panel was live: sent once it connects. */
  const starter = useRef<{ channel: Channel; text: string } | null>(null);

  /** The assistant in the side panel. A support call or chat ends first: one conversation at a time. */
  const startAssistant = (mode: "voice" | "chat" = "voice") => {
    void phone.stop();
    setPanel("assistant");
    // Chat never asks for the microphone, and reads rather than speaks; voice falls back to chat if the mic is refused.
    void omnio.start(mode === "chat" ? { microphone: false, speakerMuted: true } : undefined);
  };

  /**
   * A support chat: the support agent in the side panel, typed (voice can be
   * turned on later). The assistant ends first. Same conversation as support calls.
   */
  const chatSupport = () => {
    void omnio.stop();
    void phone.stop();
    supportKind.current = "support_chat";
    setPanel("support");
    void phone.start({ microphone: false, speakerMuted: true });
  };

  /** The support line: calling it, or answering the airline's call. The side panel ends first. */
  /** Calling support rings out first: the ringback tone plays for a ring or two, and until the line connects. */
  const dialing = useRef<(() => void) | null>(null);
  const callSupport = (kind: "support_call" | "support_answer", mode: "voice" | "chat" = "voice") => {
    void omnio.stop();
    void phone.stop();
    supportKind.current = kind;
    setPanel("assistant");
    const connect = () => void phone.start(mode === "chat" ? { microphone: false } : undefined);
    if (kind === "support_answer") {
      connect();

      return;
    }
    dialing.current?.();
    dialing.current = ringback();
    setDialingNow(true);
    setTimeout(connect, 1800 + Math.random() * 3200);
  };
  useEffect(() => {
    const real = phone.status;
    if (real === "live" || phone.getState().error || (real === "ended" && !dialing.current)) {
      dialing.current?.();
      dialing.current = null;
      setDialingNow(false);
    }
  }, [phone.status]);

  // A finished support chat stays in the panel while the traveler is on Support; elsewhere the assistant is back.
  useEffect(() => {
    if (panel === "support" && screen.tab !== "support" && phoneStatus !== "live" && phoneStatus !== "connecting") {
      setPanel("assistant");
    }
  }, [panel, screen.tab, phoneStatus]);

  // ── The traveler's own taps ────────────────────────────────────────────────

  const act = async (name: ActionName, args: Record<string, unknown>) => {
    // Stop the agent at the tap itself, not after the server answers.
    if (!SILENT_TAPS.has(name)) {
      void liveSession()?.stopAgentOutput();
    }
    setBusy(true);
    setError(null);
    try {
      const r = await loading(name, args, () => runAction(name, args, true));
      trackConfirmed(name, r.result.show);
      setScreen((s) => applyAction(s, name, r.result.show));
      setState(r.state);
      const note =
        name === "confirm"
          ? "Already committed by the traveler's tap; don't call confirm again. Close the loop out loud now: say what's done and the key outcome in a sentence, then ask if there's anything else."
          : name.startsWith("quote_")
            ? "A quote only, nothing is committed yet. Read it back and ask before confirming."
            : undefined;
      // What it shows (results, the quote, the booking) is in the state; the event says what they did.
      if (!SILENT_TAPS.has(name)) {
        tell({ tapped: TAPPED[name], ...(note ? { note } : {}), ...(name === "confirm" ? { result: r.result.say } : {}) });
      }

      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
      if (name === "confirm") {
        // The quote may be stale or expired now: show it as such.
        setScreen((s) => (s.quote ? { ...s, quote: { ...s.quote, status: "expired" } } : s));
      }

      return false;
    } finally {
      setBusy(false);
    }
  };

  const switchTab = (tab: Tab) => {
    if (tab === screen.tab) {
      return;
    }
    setError(null);
    // The state shows the tab: no event, so switching tabs never draws a comment.
    setScreen((s) => ({ ...s, tab }));
  };

  // ── The airline's call ─────────────────────────────────────────────────────

  // The airline rings the phone even while the assistant is open in the panel; only a support call or chat already in progress takes it instead.
  const ringing = state?.call?.status === "ringing" && !phoneLive && phoneStatus !== "connecting";
  useEffect(() => {
    if (!ringing) {
      return;
    }
    const stop = ringtone();
    const poll = setInterval(refresh, 5000);

    return () => {
      stop();
      clearInterval(poll);
    };
  }, [ringing]);

  // ── Keep the newest thing in view ──────────────────────────────────────────

  const scroller = useRef<HTMLDivElement>(null);
  const focus = [state?.call?.status, screen.tab, screen.bookView, screen.search?.outbound[0]?.flightId, screen.search?.date, screen.seatMap?.map.flightId, screen.quote?.quoteId, screen.booked?.code, screen.booking?.code, screen.rebooking?.options.length, screen.done].join("|");
  useEffect(() => {
    const el = scroller.current;
    if (!el) {
      return;
    }
    requestAnimationFrame(() => {
      // The Book tab is laid out to fit: each step starts at the top.
      if (screen.tab === "book") {
        el.scrollTo({ top: 0, behavior: "smooth" });

        return;
      }
      if (el.querySelector(".al-call")) {
        el.scrollTo({ top: 0, behavior: "smooth" });

        return;
      }
      el.querySelector(".al-quote, .al-done")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [focus]);


  // Until the sandbox has loaded, the showcase's loader stays: no empty, grey page first.
  if (!state && !problem) {
    return (
      <>
        <AppHeader title="Soniox Air · Travel assistant" />
        <ShowcaseLoader />
      </>
    );
  }

  return (
    <PointingContext.Provider value={setPointing}>
      <div className="al">
        <AppHeader title="Soniox Air · Travel assistant" />
        {problem && (
          <p className="al-problem" role="alert">
            {problem} <button type="button" onClick={() => setProblem(null)}>Dismiss</button>
          </p>
        )}
        <div className="al-band">
          <div className="al-brand">
            {/* The logo; on a phone, the mark alone. */}
            <img className="al-brand-logo" src={logoUrl} alt="Soniox Air" />
            <img className="al-brand-mark" src={markUrl} alt="Soniox Air" />
          </div>
          <nav className="al-tabs" role="tablist" aria-label="Soniox Air">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={screen.tab === t.id} className={screen.tab === t.id ? "is-on" : ""} onClick={() => switchTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
          <button
            type="button"
            className="al-my-booking"
            onClick={() => {
              setLookup(mine);
              setScreen((s) => ({ ...s, tab: "manage" }));
            }}
            title="Your booking: fill it in on Manage"
          >
            <span className="al-my-booking-label">Your booking</span>
            <span className="al-my-booking-code">{mine.code}</span>
            <span className="al-my-booking-name">{mine.lastName}</span>
          </button>
        </div>
        {/* Phone support is a call, not a chat: no side panel while on the line. Chat support is the support agent in the panel, on the right. */}
        <div className={`al-body${onCallNow ? " is-on-call" : ""}`}>
          <main className="al-work">
            {progress && <LoadingBar key={progress.start} label={progress.label} ms={progress.ms} />}
            <div className="al-scroll" ref={scroller}>
              {!state ? (
                <p className="al-empty">Loading…</p>
              ) : screen.tab === "book" ? (
                <Book
                  screen={screen}
                  setScreen={setScreen}
                  act={act}
                  tell={tell}
                  fail={setError}
                  onManage={(b) => {
                    setLookup({ code: b.code, lastName: b.lastName });
                    setScreen((s) => ({ ...s, tab: "manage", booking: b, quote: null, rebooking: null, done: null }));
                  }}
                  onSupport={(b) => {
                    setLookup({ code: b.code, lastName: b.lastName });
                    setScreen((s) => ({ ...s, tab: "support", booking: b, quote: null, rebooking: null, done: null }));
                  }}
                  today={state.today}
                  busy={busy}
                  error={error}
                />
              ) : screen.tab === "manage" ? (
                <Manage screen={screen} act={act} lookup={lookup} setLookup={setLookup} busy={busy} error={error} />
              ) : (
                <Support
                  screen={screen}
                  act={act}
                  call={state.call}
                  live={live || anyConnecting}
                  phone={dialingNow && phone.status !== "live" ? { ...phone, status: "connecting" as const } : phone}
                  onCallNow={onCallNow}
                  fresh={fresh.support}
                  busy={busy}
                  error={error}
                  onAnswer={() => callSupport("support_answer")}
                  onDecline={async () => setState(await post<Snapshot>("/call/decline"))}
                  onCall={(mode) => callSupport("support_call", mode)}
                  onChat={chatSupport}
                  lookup={lookup}
                  onLookup={async (code, lastName) => {
                    setLookup({ code, lastName });
                    // Opened from Support, the booking stays on Support.
                    if (await act("find_booking", { booking_code: code, last_name: lastName })) {
                      setScreen((s) => ({ ...s, tab: "support" }));
                    }
                  }}
                />
              )}
            </div>
          </main>

          {!onCallNow &&
            (panel === "support" ? (
              <Assistant
                key="support"
                who={SUPPORT_PERSONA}
                omnio={phone}
                onStart={(mode) => (mode === "chat" ? chatSupport() : callSupport("support_call"))}
                onStarter={(text) => {
                  starter.current = { channel: "support", text };
                  chatSupport();
                }}
                canResume={Boolean(state?.supportConversation.exists)}
                fresh={fresh.support}
                elsewhere={null}
              />
            ) : (
              <Assistant
                key="assistant"
                who={ASSISTANT_PERSONA}
                omnio={omnio}
                onStart={startAssistant}
                onStarter={(text) => {
                  starter.current = { channel: "assistant", text };
                  startAssistant("chat");
                }}
                canResume={Boolean(state?.conversation.exists)}
                fresh={fresh.assistant}
                elsewhere={null}
              />
            ))}
        </div>
        <DebugPanel omnio={phoneStatus !== "idle" && (phoneLive || phoneStatus === "connecting" || status === "idle") ? phone : omnio} />
      </div>
    </PointingContext.Provider>
  );
}
