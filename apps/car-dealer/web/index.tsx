// Car dealer frontend: the customer's phone app during a call with Jenna. Every
// tool call Omnio makes runs here: the dealership's tools go to our backend,
// display tools then put their card on screen before answering, and the
// screen tools (show_car, end_call) never leave the browser. Jenna sees the
// screen as the app's state: screen, car_in_view and loan_plan.
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { ConversationToolCallContext } from "@soniox/client";
import { useConversation, useConversationAppState } from "@soniox/react";
import { resumeFields, AppHeader, DebugPanel, type InteractionGrant, showcaseOptions, trackGoal, useConversationTracking } from "../../../shared/react/index.tsx";
import type { CarCard, CarResults, TestDrive } from "../shared/cars.ts";
import type { LoanTerm } from "../shared/financing.ts";
import { CallHeader } from "./components/call-header.tsx";
import { CarGallery } from "./components/car-gallery.tsx";
import { Chat, ChatBar } from "./components/chat.tsx";
import { ContactPanel } from "./components/contact-panel.tsx";
import { DealPanel } from "./components/deal-panel.tsx";
import { Home } from "./components/home.tsx";
import { LoanPanel } from "./components/loan-panel.tsx";
import { Sheet } from "./components/sheet.tsx";
import { hearingText, type ToolItem, toolOutput, transcript } from "./lib/call.ts";
import {
  currentDeal,
  type Loan,
  type OpenSheet,
  offerOf,
  onCard,
  openSheet,
  type Panel,
  panelFor,
  planOn,
  type TypedDetails,
} from "./lib/deal.ts";
import { carName } from "./lib/format.ts";
import { paintStyle } from "./lib/paint.ts";
import { OFFER_PHOTO, transition } from "./lib/view-transition.ts";
import "./styles.css";
import { InteractionToolError } from "@soniox/client";

type Layout = "home" | "call" | "chat" | "panel";

interface PickedTerm {
  loan: string;
  term: LoanTerm;
}

interface Visit {
  available: number;
  testDrive: TestDrive | null;
}

/** Tools that run on our backend and only answer Omnio. */
const LOOKUPS = ["get_car", "get_safety_record", "get_weather"];
/** Tools that run on our backend and whose result is a card on the customer's screen. */
const DISPLAYS = ["show_cars", "show_offer", "negotiate", "show_financing", "confirm_deal", "save_customer", "book_test_drive"];

const SCREEN_NAMES: Record<string, string> = {
  cars: "car gallery",
  deal: "offer card",
  financing: "loan card",
  contact: "contact card",
  chat: "chat",
  call: "call screen",
};

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/car-dealer${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new InteractionToolError(data?.message ?? `Request failed (${res.status})`);
  }

  return data as T;
}

function layoutOf(inCall: boolean, open: OpenSheet | null, chatOpen: boolean): Layout {
  if (!inCall) {
    return "home";
  }
  if (open) {
    return "panel";
  }

  return chatOpen ? "chat" : "call";
}

function termOnCard(loan: Loan | undefined, picked: PickedTerm | null) {
  if (loan && picked?.loan === loan.id) {
    return picked.term;
  }

  return loan?.termMonths;
}

const brief = (car: CarCard) => ({
  car_id: car.id,
  name: `${car.year} ${carName(car)} ${car.trim}`,
  price: car.price,
});

export default function CarDealer() {
  // The car the gallery shows, or showed last: a ref for the photo transition, state for Jenna.
  const focusedCar = useRef<CarCard | null>(null);
  const [carInView, setCarInView] = useState<CarCard | null>(null);
  const [cards, setCards] = useState<ToolItem[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [showCar, setShowCar] = useState<{ id: number } | null>(null);
  const [typed, setTyped] = useState<TypedDetails>({});
  const [pickedTerm, setPickedTerm] = useState<PickedTerm | null>(null);
  const [visit, setVisit] = useState<Visit | null>(null);
  const [visitError, setVisitError] = useState<string | null>(null);
  const [voice, setVoice] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  // Tool calls can overlap, so each one builds on the latest cards and panel, not on the last render's.
  const latest = useRef<{ cards: ToolItem[]; panel: Panel | null }>({ cards: [], panel: null });

  const loadVisit = () =>
    api<Visit>("/visit")
      .then((v) => {
        setVisit(v);
        setVisitError(null);
      })
      .catch((e: Error) => setVisitError(e.message));

  useEffect(() => {
    void loadVisit();
  }, []);

  /** Display tool calls in the order Omnio made them, and the newest gallery shown. */
  const calls = useRef(0);
  const newestGallery = useRef(0);

  const runOnServer = (name: string, args: unknown, call: ConversationToolCallContext) =>
    api<Record<string, unknown>>(`/tools/${name}`, {
      interaction_id: call.interaction_id,
      arguments: args,
    });

  /** Put a tool's card on screen, opening its panel when it brings a new one. Resolves once it's shown. */
  const present = (card: ToolItem) => {
    const nextCards = [...latest.current.cards, card];
    const current = latest.current.panel;
    latest.current.cards = nextCards;
    const next = panelFor(card);
    const opens =
      next !== null &&
      (next.kind === "cars" || current?.kind !== next.kind) &&
      openSheet(next, currentDeal(nextCards), nextCards) !== null;
    if (!opens) {
      return transition(() => setCards(nextCards));
    }
    latest.current.panel = next;
    const offeredCar = offerOf(card)?.car.id;
    const photo =
      offeredCar !== undefined && focusedCar.current?.id === offeredCar
        ? document.querySelector(`[data-car-photo="${offeredCar}"]`)
        : null;

    return transition(
      () => {
        setCards(nextCards);
        setPanel(next);
        setShowCar(null);
      },
      { element: photo, name: OFFER_PHOTO },
    );
  };

  const omnio = useConversation<InteractionGrant>({
    ...showcaseOptions,
    resumeOnConnectionLost: {},
    getGrant: async (context) => {
      // The backend adds the voice's name to the grant; a resumed call keeps its voice.
      const grant = await api<InteractionGrant & { voice?: string }>("/interactions", resumeFields(context));
      if (grant.voice) setVoice(grant.voice);

      return grant;
    },
    toolHandlers: {
      ...Object.fromEntries(LOOKUPS.map((name) => [name, (args: unknown, call: ConversationToolCallContext) => runOnServer(name, args, call)])),
      ...Object.fromEntries(
        DISPLAYS.map((name) => [
          name,
          async (args: unknown, call: ConversationToolCallContext) => {
            const order = ++calls.current;
            const output = await runOnServer(name, args, call);
            if (call.signal.aborted) {
              throw new InteractionToolError("Cancelled before it could be shown.");
            }
            // A correction can start a new search while the old one still runs. The
            // old one may finish last; it must not replace the newer gallery.
            if (name === "show_cars") {
              if (order < newestGallery.current) {
                throw new InteractionToolError("A newer search replaced this one, so these results were not shown.");
              }
              newestGallery.current = order;
            }
            await present({ kind: "tool", id: call.call_id, name, status: "ok", output });

            return output;
          },
        ]),
      ),
      show_car: (args: { car_id?: unknown }) => scrollGalleryTo(Number(args.car_id)),
      end_call: (_args: unknown, call: ConversationToolCallContext) => {
        // The goodbye's agent_output_start arrives before this call, so the SDK waits for it to play out.
        call.stopAfterPlayback();

        return "Hanging up once your goodbye has played.";
      },
    },
  });
  useConversationTracking(omnio);
  const inCall = omnio.isActive;

  useEffect(() => {
    if (omnio.status === "live") {
      setStartedAt((at) => at ?? Date.now());
    }
    if (omnio.status === "ended") {
      setStartedAt(null);
      void loadVisit();
    }
  }, [omnio.status]);

  const deal = currentDeal(cards);
  // The goals: a price agreed, and a test drive booked.
  const booked = deal.testDrive !== undefined;
  useEffect(() => void (deal.agreed && trackGoal("deal_agreed")), [deal.agreed]);
  useEffect(() => void (booked && trackGoal("test_drive_booked")), [booked]);
  const details = onCard(deal.customer, typed);
  const open = openSheet(panel, deal, cards);
  const term = termOnCard(deal.loan, pickedTerm);
  const layout = layoutOf(inCall, open, chatOpen);
  const items = transcript(omnio.transcript, cards);
  const hearing = hearingText(omnio);

  // What Jenna sees of the customer's screen, as the app's state. She reads the latest
  // of each at her next turn, and a change never makes her speak. Null: there is none.
  const screen = () => {
    const shown: Record<string, unknown> = { open: SCREEN_NAMES[open?.kind ?? layout] };
    if (open?.kind === "cars") {
      shown.gallery = { title: open.results.title, cars: open.results.cars.map(brief) };
    } else if (deal.offer) {
      shown.offer = { ...brief(deal.offer.car), out_the_door: deal.offer.total, price_agreed: deal.agreed };
    }
    if (open?.kind === "contact") {
      shown.details_on_card = { name: details.name?.trim() || null, email: details.email?.trim() || null };
      shown.typed_by_customer = (["name", "email"] as const).filter((field) => details[field] !== deal.customer[field]);
    }

    return shown;
  };
  // "How many miles?" after a silent swipe is about this car, also once they've switched to the chat.
  const carInViewState = !carInView
    ? null
    : open?.kind === "cars"
      ? `The customer is looking at the ${brief(carInView).name} (car_id ${carInView.id}) in the gallery.`
      : `The customer last looked at the ${brief(carInView).name} (car_id ${carInView.id}) in the gallery, which is closed now.`;
  const loanPlan =
    deal.offer && deal.loan && term
      ? { ...planOn(deal.offer, deal.loan, term), term_picked_by_customer: term !== deal.loan.termMonths, paying_by_financing: deal.financing }
      : null;
  useConversationAppState(omnio, "screen", inCall ? screen() : undefined);
  useConversationAppState(omnio, "car_in_view", carInViewState);
  useConversationAppState(omnio, "loan_plan", loanPlan);

  const scrollGalleryTo = async (id: number) => {
    const gallery = latest.current.cards.findLast(
      (card) => card.name === "show_cars" && toolOutput<CarResults>(card)?.cars.some((car) => car.id === id),
    );
    if (!gallery) {
      throw new InteractionToolError("That car isn't in a gallery; use show_cars first");
    }
    if (open?.kind === "cars" && open.id === gallery.id) {
      setShowCar({ id });
    } else {
      latest.current.panel = { kind: "cars", id: gallery.id };
      await transition(() => {
        setPanel({ kind: "cars", id: gallery.id });
        setShowCar({ id });
      });
    }

    return { shown: true };
  };

  const startCall = () =>
    transition(() => {
      latest.current = { cards: [], panel: null };
      setCards([]);
      focusedCar.current = null;
      setCarInView(null);
      setShowCar(null);
      setTyped({});
      setPickedTerm(null);
      setPanel(null);
      setChatOpen(false);
      void omnio.start();
    });
  const hangUp = () => transition(() => void omnio.stop());
  const setPanelTo = (next: Panel | null) => {
    latest.current.panel = next;
    setPanel(next);
  };
  const showChat = () =>
    transition(() => {
      setPanelTo(null);
      setChatOpen(true);
    });
  const toggleChat = () =>
    transition(() => {
      setPanelTo(null);
      setChatOpen(layout !== "chat");
    });
  const openPanel = (next: Panel) =>
    transition(() => {
      setPanelTo(next);
      setShowCar(null);
    });
  const closePanel = () => transition(() => setPanelTo(null));

  const toggleMute = () => {
    const muted = !omnio.microphoneMuted;
    omnio.setMicrophoneMuted(muted);
    void omnio.sendEvent(
      "user",
      muted
        ? "The customer muted their microphone, so nothing they say comes through."
        : "The customer unmuted their microphone.",
    );
  };

  const sendMessage = (e: FormEvent) => {
    e.preventDefault();
    void omnio.sendUserText(message);
    setMessage("");
  };

  const sheet = () => {
    switch (open?.kind) {
      case "cars": {
        const { results } = open;
        const subtitle =
          results.cars.length < results.total
            ? `Showing ${results.cars.length} of ${results.total}`
            : `${results.total} available`;

        return (
          <Sheet title={results.title} subtitle={subtitle} onClose={closePanel}>
            <CarGallery
              key={open.id}
              cars={results.cars}
              showCar={showCar}
              onFocus={(car) => {
                focusedCar.current = car;
                setCarInView(car);
              }}
            />
          </Sheet>
        );
      }
      case "deal":
        return (
          <Sheet title="Your offer" subtitle={carName(open.offer.car)} onClose={closePanel}>
            <DealPanel offer={open.offer} />
          </Sheet>
        );
      case "financing":
        return (
          <Sheet title="Monthly payments" subtitle={carName(open.offer.car)} onClose={closePanel}>
            <LoanPanel
              offer={open.offer}
              loan={open.loan}
              term={term ?? open.loan.termMonths}
              onPickTerm={(picked) => {
                setPickedTerm({ loan: open.loan.id, term: picked });
                // If the plan on file can't change, the card goes back to it rather than show a plan we don't hold.
                api("/loan-term", { interaction_id: omnio.interactionId, term_months: picked }).catch(() =>
                  setPickedTerm(null),
                );
              }}
            />
          </Sheet>
        );
      case "contact":
        return (
          <Sheet title="Your details" subtitle="For your offer and test drive" onClose={closePanel}>
            <ContactPanel
              offer={open.offer}
              financing={deal.financing && deal.loan ? planOn(open.offer, deal.loan, term) : undefined}
              customer={details}
              heard={deal.customer}
              onType={(field, value) =>
                setTyped((previous) => ({ ...previous, [field]: { value, over: deal.customer[field] } }))
              }
              onTyped={(field, value) =>
                void omnio.sendEvent(
                  "user",
                  `The customer typed their ${field === "name" ? "full name" : "email"} on the contact card, so it's correct as typed: ${value}`,
                )
              }
            />
          </Sheet>
        );
      default:
        return null;
    }
  };

  const body = () => {
    if (layout === "home") {
      return (
        <main className="app" data-layout="home">
          <Home
            ready={visit !== null}
            testDrive={visit?.testDrive ?? undefined}
            again={omnio.status === "ended"}
            onCall={startCall}
            error={omnio.error?.message ?? visitError}
          />
        </main>
      );
    }

    return (
      <main className="app" data-layout={layout} style={paintStyle(open?.kind === "cars" ? null : deal.offer?.car.exteriorColor)}>
        <CallHeader
          omnio={omnio}
          startedAt={startedAt}
          compact={layout !== "call"}
          chatOpen={layout === "chat"}
          onToggleChat={toggleChat}
          onMute={toggleMute}
          onHangUp={hangUp}
        />
        {layout === "chat" && (
          <>
            <Chat items={items} hearing={hearing} onOpen={openPanel} />
            <form className="compose" onSubmit={sendMessage}>
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Type a message"
                aria-label="Type a message to Jenna"
                disabled={omnio.status !== "live"}
              />
              <button type="submit" disabled={omnio.status !== "live" || !message.trim()}>
                Send
              </button>
            </form>
          </>
        )}
        {layout === "panel" && (
          <>
            <ChatBar items={items} hearing={hearing} onOpen={showChat} />
            {sheet()}
          </>
        )}
      </main>
    );
  };

  return (
    <div className="cd">
      <AppHeader title="Car dealer">
        {voice && <span className="cd-voice">Voice: {voice}</span>}
      </AppHeader>
      <div className="cd-stage">{body()}</div>
      <DebugPanel omnio={omnio} />
    </div>
  );
}
