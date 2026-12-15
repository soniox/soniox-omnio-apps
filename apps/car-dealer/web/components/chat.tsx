import {
  CalendarCheck,
  ChevronUp,
  CircleCheck,
  FileText,
  ImageOff,
  Landmark,
  UserRound,
} from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import type {
  AgreedDeal,
  CarResults,
  Customer,
  Financing,
  TestDrive,
} from "../../shared/cars.ts";
import {
  said,
  type ToolItem,
  type TranscriptItem,
  toolOutput,
} from "../lib/call.ts";
import { isCard, offerOf, type Panel } from "../lib/deal.ts";
import { carName, money } from "../lib/format.ts";

const WORKING: Record<string, string> = {
  show_cars: "Searching the lot",
  get_car: "Checking the details",
  get_safety_record: "Checking the safety record",
  get_weather: "Checking the forecast",
  show_offer: "Preparing your offer",
  show_financing: "Working out the payments",
  save_customer: "Saving your details",
  negotiate: "Checking with the manager",
  book_test_drive: "Booking your test drive",
};

function readingOrder(items: TranscriptItem[]) {
  const ordered: TranscriptItem[] = [];
  let held: TranscriptItem[] = [];
  for (const item of items) {
    if (isCard(item)) {
      held.push(item);
      continue;
    }
    ordered.push(item);
    if (item.kind === "agent" && said(item) && held.length) {
      ordered.push(...held);
      held = [];
    }
  }

  return [...ordered, ...held];
}

export function Chat({
  items,
  hearing,
  onOpen,
}: {
  items: TranscriptItem[];
  hearing: string;
  onOpen: (panel: Panel) => void;
}) {
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  useLayoutEffect(() => {
    const el = log.current;
    if (el && pinned.current) {
      el.scrollTop = el.scrollHeight;
    }
  });

  return (
    <section className="chat" aria-label="Conversation">
      <div
        ref={log}
        className="chat-log"
        role="log"
        tabIndex={-1}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {readingOrder(items).map((item) => (
          <ChatItem key={item.id} item={item} onOpen={onOpen} />
        ))}
        {hearing && (
          <p className="bubble bubble--user bubble--live">{hearing}</p>
        )}
      </div>
    </section>
  );
}

function ChatItem({
  item,
  onOpen,
}: {
  item: TranscriptItem;
  onOpen: (panel: Panel) => void;
}) {
  switch (item.kind) {
    case "agent":
      return said(item) ? (
        <p className="bubble bubble--agent">{said(item)}</p>
      ) : null;
    case "user":
      return <p className="bubble bubble--user">{item.text}</p>;
    case "tool":
      return <ToolCard item={item} onOpen={onOpen} />;
  }
}

function ToolCard({
  item,
  onOpen,
}: {
  item: ToolItem;
  onOpen: (panel: Panel) => void;
}) {
  if (item.status === "running") {
    const note = WORKING[item.name];

    return note ? <p className="chat-note chat-note--working">{note}</p> : null;
  }

  switch (item.name) {
    case "show_cars": {
      const results = toolOutput<CarResults>(item);
      if (!results) {
        return null;
      }
      if (!results.cars.length) {
        return <p className="chat-note">No cars matched “{results.title}”</p>;
      }
      const cheapest = Math.min(...results.cars.map((car) => car.price));

      return (
        <Card
          thumbs={results.cars}
          title={results.title}
          detail={`${results.total} cars from ${money(cheapest)}`}
          action="View"
          onOpen={() => onOpen({ kind: "cars", id: item.id })}
        />
      );
    }
    case "show_offer":
    case "negotiate": {
      const offer = offerOf(item);
      if (!offer) {
        return null;
      }
      const label = item.name === "negotiate" ? "New offer" : "Offer";
      const discount =
        offer.discount > 0 ? `, ${money(offer.discount)} off` : "";

      return (
        <Card
          icon={<FileText />}
          title={`${label} ${money(offer.total)}`}
          detail={carName(offer.car) + discount}
          onOpen={() => onOpen({ kind: "deal" })}
        />
      );
    }
    case "show_financing": {
      const loan = toolOutput<Financing>(item);
      if (!loan) {
        return null;
      }

      return (
        <Card
          icon={<Landmark />}
          title={`${money(loan.plan.monthlyPayment)} a month, ${loan.plan.termMonths} months`}
          detail={`${carName(loan.offer.car)}, ${money(loan.plan.downPayment)} down`}
          onOpen={() => onOpen({ kind: "financing" })}
        />
      );
    }
    case "confirm_deal": {
      const deal = toolOutput<AgreedDeal>(item);
      if (!deal) {
        return null;
      }
      const monthly = deal.financing
        ? `, ${money(deal.financing.monthlyPayment)} a month`
        : "";

      return (
        <Card
          icon={<CircleCheck />}
          title={`Agreed at ${money(deal.offer.total)}`}
          detail={carName(deal.offer.car) + monthly}
          onOpen={() => onOpen({ kind: "contact" })}
        />
      );
    }
    case "book_test_drive": {
      const drive = toolOutput<TestDrive>(item);
      if (!drive) {
        return null;
      }

      return (
        <Card
          icon={<CalendarCheck />}
          title={`Test drive ${drive.when}`}
          detail={carName(drive.car)}
        />
      );
    }
    case "save_customer": {
      const customer = toolOutput<Customer>(item);
      if (!customer) {
        return null;
      }

      return (
        <Card icon={<UserRound />} onOpen={() => onOpen({ kind: "contact" })}>
          <dl className="card-bubble-text">
            {customer.name && (
              <div>
                <dt>Name</dt>
                <dd>{customer.name}</dd>
              </div>
            )}
            {customer.email && (
              <div>
                <dt>Email</dt>
                <dd>{customer.email}</dd>
              </div>
            )}
          </dl>
        </Card>
      );
    }
    default:
      return null;
  }
}

function Thumbs({ cars }: { cars: CarResults["cars"] }) {
  return (
    <span className="thumbs" aria-hidden>
      {cars.slice(0, 3).map((car) =>
        car.photo ? (
          <img key={car.id} src={car.photo} alt="" />
        ) : (
          <span key={car.id} className="thumb-empty">
            <ImageOff size={16} />
          </span>
        ),
      )}
    </span>
  );
}

function Card({
  icon,
  thumbs,
  title,
  detail,
  action = "Open",
  onOpen,
  children,
}: {
  icon?: ReactNode;
  thumbs?: CarResults["cars"];
  title?: string;
  detail?: string;
  action?: string;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const content = (
    <>
      {thumbs ? (
        <Thumbs cars={thumbs} />
      ) : (
        <span className="card-bubble-icon" aria-hidden>
          {icon}
        </span>
      )}
      {children ?? (
        <span className="card-bubble-text">
          <strong>{title}</strong>
          <span>{detail}</span>
        </span>
      )}
      {onOpen && <span className="card-bubble-action">{action}</span>}
    </>
  );
  const className =
    children || !onOpen ? "card-bubble card-bubble--form" : "card-bubble";
  if (!onOpen) {
    return <div className={className}>{content}</div>;
  }

  return (
    <button type="button" className={className} onClick={onOpen}>
      {content}
    </button>
  );
}

function TailText({ text, more }: { text: string; more: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const fit = () => {
      const words = text.split(" ");
      const end = more && text ? "…" : "";
      el.textContent = text + end;
      for (
        let start = 1;
        el.scrollWidth > el.clientWidth && start < words.length;
        start++
      ) {
        el.textContent = `…${words.slice(start).join(" ")}${end}`;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);

    return () => observer.disconnect();
  }, [text, more]);

  return <span ref={ref} className="chat-bar-text" />;
}

export function ChatBar({
  items,
  hearing,
  onOpen,
}: {
  items: TranscriptItem[];
  hearing: string;
  onOpen: () => void;
}) {
  const last = items.findLast(
    (item) => (item.kind === "agent" && said(item)) || item.kind === "user",
  );
  const you = Boolean(hearing) || last?.kind === "user";
  const speaking = last?.kind === "agent" && last.speaking;
  let text = hearing;
  if (!text && last?.kind === "agent") {
    text = said(last);
  } else if (!text && last?.kind === "user") {
    text = last.text;
  }

  return (
    <button type="button" className="chat chat--bar" onClick={onOpen}>
      <span className="chat-bar-who">{you ? "You" : "Jenna"}</span>
      <TailText text={text} more={!hearing && speaking} />
      <ChevronUp className="chat-bar-chevron" aria-hidden />
      <span className="visually-hidden">Show chat</span>
    </button>
  );
}
