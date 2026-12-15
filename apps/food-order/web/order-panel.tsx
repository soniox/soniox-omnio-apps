import { CircleCheck, Nfc, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { itemCount, itemName, itemOptions, lineTotal, money, type OrderState, orderTotal } from "../shared/order.ts";

export type PayState = "ready" | "processing" | "declined" | "approved";

/** The tray: the order as it builds, the total, and the card reader once it's time to pay. */
export function OrderPanel({
  order,
  pay,
  freshLine,
  onRemove,
  onCheckout,
  onTap,
}: {
  order: OrderState;
  pay: PayState;
  /** The line just added or changed, to pop it in. */
  freshLine: { lineId: number; key: number } | null;
  onRemove: (lineId: number) => void;
  onCheckout: () => void;
  onTap: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // Keep what was just added in view.
  useEffect(() => {
    if (!freshLine) return;
    list.current?.querySelector(".is-fresh")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [freshLine]);
  const count = itemCount(order.items);
  const total = orderTotal(order.items);

  return (
    <aside className="mc-tray" aria-label="Your order">
      <header className="mc-tray-head">
        <h2>Your order</h2>
        {count > 0 && <span className="mc-count">{count === 1 ? "1 item" : `${count} items`}</span>}
      </header>

      {order.items.length === 0 ? (
        <div className="mc-tray-empty">
          <p>Your order shows up here.</p>
          <p>Just say what you’d like.</p>
        </div>
      ) : (
        <ul className="mc-lines" data-tray ref={list}>
          {order.items.map((item) => {
            const fresh = freshLine?.lineId === item.lineId;
            const opts = itemOptions(item);
            return (
              <li key={fresh ? `${item.lineId}-${freshLine.key}` : item.lineId} className={fresh ? "mc-line is-fresh" : "mc-line"}>
                <span className="mc-line-qty">{item.quantity}×</span>
                <div className="mc-line-text">
                  <strong>{itemName(item)}</strong>
                  {opts.length > 0 && <span>{opts.join(", ")}</span>}
                </div>
                <span className="mc-line-price">{lineTotal(item) === 0 ? "Free" : money(lineTotal(item))}</span>
                {order.stage !== "paid" && pay !== "processing" && (
                  <button type="button" className="mc-line-remove" aria-label={`Remove ${itemName(item)}`} onClick={() => onRemove(item.lineId)}>
                    <X size={14} strokeWidth={3} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <footer className="mc-tray-foot">
        <div className="mc-total">
          <span>Total</span>
          <strong>{money(total)}</strong>
        </div>
        {order.stage === "paying" && order.items.length > 0 ? (
          <Reader pay={pay} total={money(total)} onTap={onTap} />
        ) : (
          <button type="button" className="mc-checkout" disabled={order.items.length === 0} onClick={onCheckout}>
            Ready to pay
          </button>
        )}
      </footer>
    </aside>
  );
}

/** The contactless reader: tap (click) it to pay. */
function Reader({ pay, total, onTap }: { pay: PayState; total: string; onTap: () => void }) {
  const label = { ready: "Tap card or phone", processing: "Processing…", declined: "Card declined", approved: "Approved" }[pay];
  const sub = pay === "declined" ? "Tap again, or try another card" : pay === "ready" ? `Hold it here to pay ${total}` : "";
  return (
    <button
      type="button"
      className={`mc-reader is-${pay}`}
      onClick={onTap}
      disabled={pay === "processing" || pay === "approved"}
      aria-label={`${label}, ${total}`}
    >
      <span className="mc-reader-icon" aria-hidden="true">
        {pay === "approved" ? (
          <CircleCheck size={44} fill="currentColor" color="#fff" />
        ) : pay === "processing" ? (
          <span className="mc-spinner" />
        ) : (
          <Nfc className="mc-waves" size={44} />
        )}
      </span>
      <span className="mc-reader-text">
        <strong>{label}</strong>
        {sub && <span>{sub}</span>}
      </span>
    </button>
  );
}
