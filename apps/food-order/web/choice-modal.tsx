import { Check, Plus } from "lucide-react";
import { type Choice, type ChoiceKind, choiceOptions, drinkSize, MENU, money } from "../shared/order.ts";
import { imageUrl } from "./images.ts";

const QUESTION: Record<ChoiceKind, string> = { fries: "Want fries?", sauces: "Any sauces?", drinks: "Something to drink?" };
const LABEL: Record<ChoiceKind, string> = { fries: "Fries", sauces: "Sauces, free", drinks: "Drinks" };

/**
 * The add-ons panel: what's still open for a main (fries, sauces, drinks, or
 * any of them), each option a photo with a + that turns into a ✓ as it's
 * named. Sunny opens it when she asks about add-ons, or when a customer asks
 * what there is; a customer who says the whole order never sees it.
 */
export function ChoiceModal({
  choice,
  closing = false,
  onToggle,
  onSize,
  onDone,
  onSkip,
}: {
  choice: Choice;
  /** Answered: shown for a moment with its ticks, no longer clickable. */
  closing?: boolean;
  onToggle: (id: string) => void;
  onSize: (size: "normal" | "large") => void;
  onDone: () => void;
  onSkip: () => void;
}) {
  const single = choice.kinds.length === 1 ? choice.kinds[0] : null;
  const title = single ? QUESTION[single] : "Anything with it?";
  const friesOnly = single === "fries";

  return (
    <div className={closing ? "mc-modal-backdrop is-closing" : "mc-modal-backdrop"} inert={closing}>
      <div className={single ? `mc-choice is-single is-${single}` : "mc-choice is-multi"} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {single === "sauces" && <p className="mc-choice-note">Free, pick as many as you like</p>}

        <div className="mc-choice-groups">
          {choice.kinds.map((kind) => (
            <section key={kind} className={`mc-choice-group is-${kind}`}>
              {!single && <h3>{LABEL[kind]}</h3>}
              <div className="mc-choice-options">
                {choiceOptions(kind).map((o) => {
                  const on = choice.selected.includes(o.id);
                  const price = kind === "drinks" ? money(drinkSize(choice.size).price) : o.price ? `+${money(o.price)}` : "Free";
                  return (
                    <button key={o.id} type="button" className={on ? "mc-option is-on" : "mc-option"} aria-pressed={on} onClick={() => onToggle(o.id)}>
                      <span className="mc-option-photo">
                        <img src={imageUrl(o.image)} alt="" />
                        <span className="mc-option-mark" aria-hidden="true">
                          {on ? <Check size={20} strokeWidth={3} /> : <Plus size={20} strokeWidth={3} />}
                        </span>
                      </span>
                      <span className="mc-option-name">{o.name}</span>
                      <span className="mc-option-price">{price}</span>
                    </button>
                  );
                })}
              </div>
              {kind === "drinks" && (
                <div className="mc-size" role="radiogroup" aria-label="Drink size">
                  {MENU.drink_sizes.map((size) => (
                    <button
                      key={size.id}
                      type="button"
                      role="radio"
                      aria-checked={choice.size === size.id}
                      className={choice.size === size.id ? "is-on" : undefined}
                      onClick={() => onSize(size.id)}
                    >
                      {size.name}
                    </button>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>

        <div className="mc-choice-actions">
          <button type="button" className="mc-choice-skip" onClick={onSkip}>
            No, thanks
          </button>
          <button type="button" className="mc-choice-done" onClick={onDone} disabled={!friesOnly && choice.selected.length === 0}>
            {friesOnly ? "Yes, add fries" : "Add to order"}
          </button>
        </div>
      </div>
    </div>
  );
}
