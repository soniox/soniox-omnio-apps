import type { Offer } from "../../shared/cars.ts";
import { carName, carTrim, money } from "../lib/format.ts";
import { OFFER_PHOTO } from "../lib/view-transition.ts";

export function DealPanel({ offer }: { offer: Offer }) {
  return (
    <div className="deal">
      <section className="invoice" aria-label="Price">
        <div className="invoice-car">
          {offer.car.photo && (
            <img
              src={offer.car.photo}
              alt=""
              style={{ viewTransitionName: OFFER_PHOTO }}
            />
          )}
          <div>
            <strong>{carName(offer.car)}</strong>
            <span>{carTrim(offer.car)}</span>
            <span>Stock {offer.car.stockNumber}</span>
          </div>
        </div>
        <dl className="invoice-lines">
          <div>
            <dt>List price</dt>
            <dd>{money(offer.listPrice)}</dd>
          </div>
          {offer.discount > 0 && (
            <div className="invoice-discount" key={offer.discount}>
              <dt>Discount</dt>
              <dd>−{money(offer.discount)}</dd>
            </div>
          )}
          <div>
            <dt>Documentation fee</dt>
            <dd>{money(offer.docFee)}</dd>
          </div>
          <div>
            <dt>Sales tax ({(offer.taxRate * 100).toFixed(3)}%)</dt>
            <dd>{money(offer.tax)}</dd>
          </div>
          <div className="invoice-total">
            <dt>Out the door</dt>
            <dd key={offer.total}>{money(offer.total)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
