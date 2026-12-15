import { type Main, mainsOnPage, money, pageCount } from "../shared/order.ts";
import { imageUrl } from "./images.ts";

/**
 * The mains, six to a page (3 × 2) so nothing scrolls. With more than one
 * page, dots and "Say “show more”" sit underneath.
 */
export function MenuBoard({
  page,
  highlight,
  onTap,
  onPage,
}: {
  page: number;
  /** The main the agent is pointing at; `key` changes to replay the pulse. */
  highlight: { mainId: string; key: number } | null;
  onTap: (main: Main) => void;
  onPage: (page: number) => void;
}) {
  const pages = pageCount();

  return (
    <section className="mc-menu" aria-label="Mains">
      <ul className="mc-grid" key={page}>
        {mainsOnPage(page).map((main) => {
          const lit = highlight?.mainId === main.id;
          return (
            <li key={main.id}>
              <button
                type="button"
                className={lit ? "mc-card is-lit" : "mc-card"}
                data-main={main.id}
                key={lit ? highlight.key : undefined}
                onClick={() => onTap(main)}
              >
                <span className="mc-card-photo">
                  <img src={imageUrl(main.image)} alt="" draggable={false} />
                  {main.badge && <span className={`mc-badge is-${main.badge_tone ?? "plain"}`}>{main.badge}</span>}
                </span>
                <span className="mc-card-body">
                  <strong>{main.name}</strong>
                  <span className="mc-ingredients">
                    {/* Non-breaking hyphens: "Beer-battered" stays on one line. */}
                    {main.ingredients.map((i) => (i[0].toUpperCase() + i.slice(1)).replaceAll("-", "\u2011")).join(", ")}
                  </span>
                  <span className="mc-card-foot">
                    <span className="mc-number" aria-label={`Number ${main.number}`}>
                      #{main.number}
                    </span>
                    <span className="mc-price">{money(main.price)}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <nav className="mc-pages" aria-label="Pages">
          <span className="mc-dots">
            {Array.from({ length: pages }, (_, i) => (
              <button
                key={i}
                type="button"
                className={i === page ? "is-on" : undefined}
                aria-label={`Page ${i + 1}`}
                aria-current={i === page}
                onClick={() => onPage(i)}
              />
            ))}
          </span>
          <span className="mc-more-hint">Say “show more”</span>
        </nav>
      )}
    </section>
  );
}
