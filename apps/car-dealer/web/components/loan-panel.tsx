import { useId } from "react";
import type { Offer } from "../../shared/cars.ts";
import { LOAN_TERMS, type LoanTerm } from "../../shared/financing.ts";
import { type Loan, planOn } from "../lib/deal.ts";
import { carName, carTrim, money } from "../lib/format.ts";
import { OFFER_PHOTO } from "../lib/view-transition.ts";

const percent = (rate: number) => `${(rate * 100).toFixed(2)}%`;

export function LoanPanel({
  offer,
  loan,
  term,
  onPickTerm,
}: {
  offer: Offer;
  loan: Loan;
  term: LoanTerm;
  onPickTerm: (term: LoanTerm) => void;
}) {
  const id = useId();
  const plan = planOn(offer, loan, term);

  return (
    <div className="deal">
      <section className="invoice" aria-label="Loan">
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
            <span>{money(offer.total)} out the door</span>
          </div>
        </div>

        <p className="loan-payment">
          <strong key={plan.monthlyPayment}>
            {money(plan.monthlyPayment)}
          </strong>
          <span>a month for {plan.termMonths} months</span>
        </p>

        <fieldset className="loan-terms">
          <legend className="visually-hidden">Loan term in months</legend>
          {LOAN_TERMS.map((months) => (
            <label key={months} className="loan-term">
              <input
                className="loan-term-input"
                type="radio"
                name={`${id}-term`}
                value={months}
                checked={months === term}
                onChange={() => onPickTerm(months)}
              />
              <span className="loan-term-months">{months}</span>
              <span className="loan-term-payment">
                {money(planOn(offer, loan, months).monthlyPayment)}
              </span>
            </label>
          ))}
        </fieldset>

        <dl className="invoice-lines">
          <div>
            <dt>Out the door</dt>
            <dd>{money(plan.total)}</dd>
          </div>
          <div>
            <dt>Down payment</dt>
            <dd>−{money(plan.downPayment)}</dd>
          </div>
          <div>
            <dt>Amount financed</dt>
            <dd>{money(plan.amountFinanced)}</dd>
          </div>
          <div>
            <dt>Rate ({plan.termMonths} months)</dt>
            <dd>{percent(plan.apr)} APR</dd>
          </div>
          <div>
            <dt>Interest over the loan</dt>
            <dd>{money(plan.totalInterest)}</dd>
          </div>
          <div className="invoice-total">
            <dt>Total with down payment</dt>
            <dd key={plan.totalCost}>{money(plan.totalCost)}</dd>
          </div>
        </dl>
      </section>
      <p className="details-hint">
        Rates are for good credit. Your final rate is set after a credit check
        with our finance team when you come in.
      </p>
    </div>
  );
}
