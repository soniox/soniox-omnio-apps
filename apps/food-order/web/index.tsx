// McSoniox: a drive-thru order screen. A car pulls up, Sunny (the voice agent)
// takes the order as a list of items, in the order they're said (regulars
// dictate it; a hesitant customer gets one question at a time on screen), and
// the customer taps the card reader to pay. The menu is data/menu.json; the
// order lives in this browser's localStorage, and every tool runs here. Sunny
// sees the menu and the order as the app's state (`menu`, `order`).
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useConversation, useConversationAppState } from "@soniox/react";
import { AppHeader, DebugPanel, DesktopOnly, fetchGrant, resumeFields, showcaseOptions, trackGoal, useConversationTracking } from "../../../shared/react/index.tsx";
import {
  addItems,
  askChoice,
  EMPTY,
  findAny,
  findMain,
  finishChoice,
  type Choice,
  type ChoiceArgs,
  type Item,
  type Main,
  mainsOnPage,
  menuForAgent,
  money,
  type OrderState,
  orderState,
  orderTotal,
  pageCount,
  pageOf,
  readback,
  removeItem,
  setChoice,
  summary,
  updateItem,
} from "../shared/order.ts";
import { ChoiceModal } from "./choice-modal.tsx";
import { MenuBoard } from "./menu.tsx";
import { OrderPanel, type PayState } from "./order-panel.tsx";
import { IdleScreen, Logo, ThankYouScreen, VoiceOrb } from "./screens.tsx";
import { playApproved } from "./sounds.ts";
import "./styles.css";
import type { InteractionGrant } from "../../../shared/protocol.ts";
import { InteractionToolError } from "@soniox/client";

const STORAGE = "mcsoniox-order-v3";
const DISPLAY = { width: 1180, height: 820 };
const DECLINE_CHANCE = 0.1;
/** How long an answered panel stays up, showing what was picked. */
const CLOSING_MS = 1400;
/** After paying and the goodbye: how long until the car has left and the screen resets. */
const RESET_AFTER_MS = 8000;

/** The menu as Sunny reads it. It never changes while the page is open. */
const MENU_STATE = menuForAgent();

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function load(): OrderState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "null") as OrderState | null;
    if (!saved || !Array.isArray(saved.items) || !saved.items.every((i) => findAny(i.id))) return EMPTY;
    return { ...EMPTY, ...saved, choice: Array.isArray(saved.choice?.kinds) ? saved.choice : null };
  } catch {
    return EMPTY;
  }
}

/** Scale the fixed-size display to fit the space it's given. */
function useFit() {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / (DISPLAY.width + 48), el.clientHeight / (DISPLAY.height + 48), 1.25));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { box, scale };
}

/** A copy of the main's photo flies from its card into the tray. */
function flyToTray(mainId: string) {
  if (reducedMotion()) return;
  const img = document.querySelector<HTMLImageElement>(`.mc-card[data-main="${mainId}"] img`);
  const tray = document.querySelector<HTMLElement>(".mc-tray-head");
  if (!img || !tray) return;
  const from = img.getBoundingClientRect();
  const to = tray.getBoundingClientRect();
  const ghost = img.cloneNode() as HTMLImageElement;
  ghost.className = "mc-fly";
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(ghost);
  const dx = to.left + 40 - from.left - from.width / 2;
  const dy = to.top + 20 - from.top - from.height / 2;
  ghost
    .animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(0.55)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.12)`, opacity: 0.2 },
      ],
      { duration: 700, easing: "cubic-bezier(.5,0,.3,1)" },
    )
    .finished.finally(() => ghost.remove());
}

export default function McSoniox() {
  return (
    <DesktopOnly title="McSoniox drive-thru">
      <McSonioxApp />
    </DesktopOnly>
  );
}

function McSonioxApp() {
  const [order, setOrder] = useState<OrderState>(load);
  const orderRef = useRef(order);
  const [pay, setPay] = useState<PayState>("ready");
  const [highlight, setHighlight] = useState<{ mainId: string; key: number } | null>(null);
  const [freshLine, setFreshLine] = useState<{ lineId: number; key: number } | null>(null);
  /** A panel that has just been answered: it stays up for a moment with its ticks, so the customer sees what was taken. */
  const [closing, setClosing] = useState<Choice | null>(null);
  const { box, scale } = useFit();

  /** Every change goes through here: the ref is current at once, for back-to-back tool calls. */
  const commit = useCallback((next: OrderState) => {
    orderRef.current = next;
    setOrder(next);
    if (next.stage === "idle" && next.items.length === 0) localStorage.removeItem(STORAGE);
    else localStorage.setItem(STORAGE, JSON.stringify(next));
  }, []);

  const point = (mainId: string) => setHighlight({ mainId, key: Date.now() });

  /**
   * A change from a tool or a tap. The order reaches Sunny as the `order` state ahead
   * of the tool's result, so the result only says where the add-ons question stands.
   */
  const change = (run: (o: OrderState) => OrderState) => {
    const current = orderRef.current;
    if (current.stage === "paid") throw new InteractionToolError("This order is already paid.");
    const next = run(current);
    commit(next.stage === "idle" ? { ...next, stage: "ordering" } : next);
    if (pay === "declined") setPay("ready");
    return { done: true, add_ons: summary(orderRef.current).add_ons };
  };

  /** Items go into the order: lines pop in, and a main's photo flies from its card. */
  const add = (run: (o: OrderState) => { state: OrderState; added: Item[] }) => {
    let added: Item[] = [];
    const result = change((o) => {
      const r = run(o);
      added = r.added;
      return r.state;
    });
    if (added.length) {
      setFreshLine({ lineId: added.at(-1)!.lineId, key: Date.now() });
      added
        .filter((i) => i.kind === "main")
        .forEach((i, n) => setTimeout(() => flyToTray(i.id), n * 180));
    }
    return result;
  };

  /** Close the panel: the picks go into the order at once, and the panel lingers with its ticks. */
  const finish = (args: ChoiceArgs) => {
    const panel = orderRef.current.choice;
    let ticked: string[] = [];
    const result = add((o) => {
      const r = finishChoice(o, args);
      ticked = r.ticked;
      return r;
    });
    if (panel && ticked.length > 0) setClosing({ ...panel, selected: ticked });
    return result;
  };

  const turnPage = (direction: string) => {
    const pages = pageCount();
    const o = orderRef.current;
    const page = direction === "first" ? 0 : direction === "previous" ? Math.max(0, o.page - 1) : (o.page + 1) % pages;
    commit({ ...o, page });
    return {
      page: page + 1,
      of: pages,
      ...(pages === 1 ? { note: "All the mains fit on one page." } : {}),
      mains_on_screen: mainsOnPage(page).map((m) => m.name),
    };
  };

  const omnio = useConversation<InteractionGrant>({
    ...showcaseOptions,
    resumeOnConnectionLost: {},
    getGrant: (context) => fetchGrant("/api/food-order/interactions", { mid_order: orderRef.current.items.length > 0, ...resumeFields(context) }),
    toolHandlers: {
      add_items: ({ items, ask_add_ons }) =>
        add((o) => {
          const r = addItems(o, items);
          const open = Array.isArray(ask_add_ons) ? ask_add_ons : [];
          // The panel opens in the same call, so the add-ons question can't be forgotten.
          return open.length > 0 ? { ...r, state: askChoice(r.state, open) } : r;
        }),
      update_item: ({ line_id, ...args }) => change((o) => updateItem(o, Number(line_id), args)),
      remove_item: ({ line_id }) => change((o) => removeItem(o, Number(line_id))),
      ask_choice: ({ kinds, kind }) =>
        change((o) => {
          const next = askChoice(o, kinds ?? kind);
          // The same panel is already up (add_items opened it): leave it, ticks and all.
          return o.choice && o.choice.kinds.join() === next.choice!.kinds.join() ? o : next;
        }),
      finish_choice: (args) => finish(args),
      show_main: ({ main_id }) => {
        const main = findMain(String(main_id ?? ""));
        if (!main) throw new InteractionToolError(`There's no main "${String(main_id)}".`);
        commit({ ...orderRef.current, page: pageOf(main.id) });
        point(main.id);
        return { shown: main.name };
      },
      show_menu_page: ({ direction }) => turnPage(String(direction)),
      go_to_payment: ({ order_confirmed }) => {
        const o = orderRef.current;
        if (o.items.length === 0) throw new InteractionToolError("The order is empty.");
        if (order_confirmed !== true) {
          throw new InteractionToolError("Not yet: read the whole order and the total back to them, ask if it's right, and call this once they say yes.");
        }
        if (o.stage !== "paid") commit({ ...o, stage: "paying", choice: null });
        setPay("ready");
        return { readback: readback(o.items), total: money(orderTotal(o.items)), screen: "The card reader is showing." };
      },
      end_conversation: (_args, call) => {
        call.stopAfterPlayback();
        return "Ending the conversation.";
      },
    },
  });
  useConversationTracking(omnio);
  const live = omnio.isLive;

  // What Sunny sees: the menu (the backend sends the same as the interaction's initial
  // state, so she has it from the customer's first word) and the order as it is on
  // screen, with the card reader while paying. A change never makes her speak.
  useConversationAppState(omnio, "menu", MENU_STATE);
  useConversationAppState(omnio, "order", orderState(order, order.stage === "paying" ? { card_reader: pay } : {}));

  // What the customer did on the screen is a user event; what the card reader decided is a system event.
  const tell = (content: Record<string, unknown>, source: "user" | "system" = "user") => {
    if (live) void omnio.sendEvent(source, content);
  };

  const arrive = () => {
    commit({ ...orderRef.current, stage: "ordering" });
    void omnio.start();
  };

  const nextCar = () => {
    void omnio.stop();
    setPay("ready");
    setHighlight(null);
    setClosing(null);
    commit(EMPTY);
  };

  // What the customer does by hand goes through the same functions, and Sunny hears about it.
  // The event's turn reads the order as the tap left it, so the event needn't carry it.
  const byHand = (type: string, run: (o: OrderState) => OrderState) => {
    try {
      change(run);
      tell({ type });
    } catch (e) {
      tell({ type: "customer_tap_failed", error: (e as Error).message });
    }
  };

  const tapMain = (main: Main) => {
    point(main.id);
    if (orderRef.current.stage === "paid") return;
    try {
      add((o) => addItems(o, [{ item: main.id }]));
      tell({ type: "customer_tapped_main_and_it_was_added", item: main.name });
    } catch (e) {
      tell({ type: "customer_tap_failed", error: (e as Error).message });
    }
  };

  const toggleChoice = (id: string) => {
    const c = orderRef.current.choice;
    if (!c) return;
    const selected = c.selected.includes(id) ? c.selected.filter((x) => x !== id) : [...c.selected, id];
    byHand("customer_ticked_on_the_panel", (o) => setChoice(o, { selected }));
  };

  const finishByHand = (addIt: boolean) => {
    const c = orderRef.current.choice;
    if (!c) return;
    try {
      const friesOnly = c.kinds.length === 1 && c.kinds[0] === "fries";
      finish(friesOnly && addIt ? { selected: ["fries"] } : { add: addIt });
      tell({ type: addIt ? "customer_pressed_add_on_the_panel" : "customer_pressed_no_thanks_on_the_panel", panel: c.kinds });
    } catch (e) {
      tell({ type: "customer_tap_failed", error: (e as Error).message });
    }
  };

  const removeByHand = (lineId: number) => byHand("customer_removed_item_on_screen", (o) => removeItem(o, lineId));

  const checkoutByHand = () => {
    commit({ ...orderRef.current, stage: "paying", choice: null });
    setPay("ready");
    tell({ type: "customer_pressed_ready_to_pay", total: money(orderTotal(orderRef.current.items)) });
  };

  const tapToPay = async () => {
    if (pay === "processing" || pay === "approved") return;
    setPay("processing");
    await wait(1600);
    const total = money(orderTotal(orderRef.current.items));
    if (Math.random() < DECLINE_CHANCE) {
      setPay("declined");
      commit({ ...orderRef.current, declines: orderRef.current.declines + 1 });
      tell({ type: "payment_declined", total }, "system");
      return;
    }
    setPay("approved");
    playApproved();
    const orderNumber = 100 + Math.floor(Math.random() * 900);
    tell({ type: "payment_approved", total, order_number: orderNumber }, "system");
    await wait(1100);
    commit({ ...orderRef.current, stage: "paid", orderNumber, paidAt: new Date().toISOString() });
    trackGoal("order_paid");
  };

  // Paid and the goodbye is over: the car drives on to the window, and (as a
  // real drive-thru's sensor would) the screen resets for the next one.
  const conversationOver = omnio.canStart;
  useEffect(() => {
    if (order.stage !== "paid" || !conversationOver) return;
    const t = setTimeout(nextCar, RESET_AFTER_MS);
    return () => clearTimeout(t);
  }, [order.stage, conversationOver]);

  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => setClosing(null), CLOSING_MS);
    return () => clearTimeout(t);
  }, [closing]);

  // The agent's highlight fades after a few seconds.
  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => setHighlight(null), 4000);
    return () => clearTimeout(t);
  }, [highlight]);

  const lastAgent = omnio.transcript.findLast((i) => i.type === "agent_output" && i.text);
  const speaking = omnio.isAgentSpeaking;
  const hearing = (omnio.hearing.final + omnio.hearing.nonfinal).trim();
  const voiceMode = omnio.isConnecting ? "connecting" : !live ? "off" : speaking ? "speaking" : "listening";
  const caption = hearing ? `“${hearing}”` : lastAgent?.type === "agent_output" ? lastAgent.text.replace(/\[[a-z ]+\]\s*/gi, "") : "";

  return (
    <div className="mc">
      <AppHeader title="McSoniox drive-thru" />

      <main className="mc-stage" ref={box}>
        <div className="mc-display" style={{ width: DISPLAY.width, height: DISPLAY.height, transform: `scale(${scale})` }}>
          {order.stage === "idle" ? (
            <IdleScreen onArrive={arrive} />
          ) : order.stage === "paid" ? (
            <ThankYouScreen order={order} conversation={omnio.conversation} live={live} />
          ) : (
            <div className="mc-ordering">
              <header className="mc-top">
                <Logo size={30} conversation={omnio.conversation} live={live} />
                <VoiceOrb mode={voiceMode} caption={caption} conversation={omnio.conversation} onStart={() => void omnio.start()} />
              </header>
              <div className="mc-body">
                <MenuBoard page={order.page} highlight={highlight} onTap={tapMain} onPage={(page) => commit({ ...orderRef.current, page })} />
                <OrderPanel
                  order={order}
                  pay={pay}
                  freshLine={freshLine}
                  onRemove={removeByHand}
                  onCheckout={checkoutByHand}
                  onTap={() => void tapToPay()}
                />
              </div>
              {(order.choice ?? closing) && (
                <ChoiceModal
                  choice={(order.choice ?? closing)!}
                  closing={!order.choice}
                  onToggle={toggleChoice}
                  onSize={(size) => byHand("customer_picked_size_on_the_panel", (o) => setChoice(o, { size }))}
                  onDone={() => finishByHand(true)}
                  onSkip={() => finishByHand(false)}
                />
              )}
              {omnio.error && (
                <p className="mc-error" role="alert">
                  {omnio.error.message}
                </p>
              )}
            </div>
          )}
        </div>
      </main>

      <DebugPanel omnio={omnio} />
    </div>
  );
}
