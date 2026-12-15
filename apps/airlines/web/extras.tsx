// The extras step, between the travelers form and the review: meals, checked
// bags and travel insurance (seats are on the seat map beside it). Prices
// shown here come from the same constants the server charges; the review is
// the price that counts.
import { BAG_PRICE_CENTS, FREE_BAGS, INSURANCE_CENTS } from "../fixtures/seed.ts";
import { MEAL_LABEL, money } from "../shared/format.ts";
import { type Cabin, MAX_BAGS, type Meal, MEALS } from "../shared/types.ts";
import { ShieldIcon, UserIcon } from "./icons.tsx";
import { Picker } from "./picker.tsx";
import type { Screen } from "./screen.ts";

export function extrasCost(s: Pick<Screen, "extras" | "names">, cabin: Cabin, flights: number) {
  const bags = flights * s.extras.bags.reduce((sum, b) => sum + Math.max(0, b - FREE_BAGS[cabin]) * BAG_PRICE_CENTS, 0);
  const insurance = s.extras.insurance ? s.names.length * INSURANCE_CENTS : 0;

  return { bags, insurance };
}

export function ExtrasPanel({
  screen,
  setScreen,
  cabin,
}: {
  screen: Screen;
  setScreen: (f: (s: Screen) => Screen) => void;
  cabin: Cabin;
}) {
  const setExtras = (patch: Partial<Screen["extras"]>) => setScreen((s) => ({ ...s, extras: { ...s.extras, ...patch } }));
  const free = FREE_BAGS[cabin];

  return (
    <div className="al-extras">
      <h3 className="al-extras-title">Meals and bags</h3>
      <ul className="al-extras-list">
        {screen.names.map((t, i) => (
          <li key={i} className="al-extras-row">
            <div className="al-extras-who">
              <span className="al-traveler-icon">
                <UserIcon width={16} height={16} />
              </span>
              <span>
                <b>{t.firstName ? `${t.firstName} ${t.lastName}`.trim() : `Traveler ${i + 1}`}</b>
                <small>{t.type === "adult" ? "Adult" : t.type === "child" ? "Child" : "Infant, on a lap"}</small>
              </span>
            </div>
            <div className="al-extras-meal">
              <small>Meal</small>
              <Picker
                variant="inline"
                ariaLabel={`Meal for traveler ${i + 1}`}
                value={(screen.extras.meals[i] ?? "standard") as Meal}
                options={MEALS.filter((m) => t.type === "child" || m !== "child").map((m) => ({ value: m, label: MEAL_LABEL[m] }))}
                onChange={(meal) => {
                  setExtras({ meals: screen.extras.meals.map((x, j) => (j === i ? meal : x)) });
                }}
              />
            </div>
            <div className="al-extras-bags">
              <small>Checked bags</small>
              {t.type === "infant" ? (
                <span className="al-extras-none">None for infants</span>
              ) : (
                <span className="al-stepper">
                  <button
                    type="button"
                    aria-label={`Fewer bags for traveler ${i + 1}`}
                    disabled={(screen.extras.bags[i] ?? 0) <= 0}
                    onClick={() => {
                      const bags = screen.extras.bags.map((x, j) => (j === i ? Math.max(0, x - 1) : x));
                      setExtras({ bags });
                    }}
                  >
                    −
                  </button>
                  <b>{screen.extras.bags[i] ?? 0}</b>
                  <button
                    type="button"
                    aria-label={`More bags for traveler ${i + 1}`}
                    disabled={(screen.extras.bags[i] ?? 0) >= MAX_BAGS}
                    onClick={() => {
                      const bags = screen.extras.bags.map((x, j) => (j === i ? Math.min(MAX_BAGS, x + 1) : x));
                      setExtras({ bags });
                    }}
                  >
                    +
                  </button>
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="al-small al-muted al-extras-note">
        {free ? `${free} checked bags included in ${cabin === "business" ? "Business" : "Economy"}. ` : ""}Each extra bag is {money(BAG_PRICE_CENTS)} per flight, less than at the airport.
      </p>
      <label className={`al-ins${screen.extras.insurance ? " is-on" : ""}`}>
        <input
          type="checkbox"
          className="al-ins-check"
          checked={screen.extras.insurance}
          onChange={(e) => {
            setExtras({ insurance: e.target.checked });
          }}
        />
        <span className="al-ins-title">
          <ShieldIcon width={18} height={18} /> Travel insurance
        </span>
        <span className="al-ins-price">
          <b>{money(INSURANCE_CENTS)}</b> each
        </span>
        <span className="al-ins-desc">Per traveler: refund if illness stops you flying, medical cover abroad, and lost or delayed bags.</span>
      </label>
    </div>
  );
}
