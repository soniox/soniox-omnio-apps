export const LOAN_TERMS = [36, 48, 60, 72] as const;
export type LoanTerm = (typeof LOAN_TERMS)[number];

export const DEFAULT_TERM: LoanTerm = 60;
export const DEFAULT_DOWN_SHARE = 0.1;

export const APR: Record<LoanTerm, number> = {
  36: 0.0649,
  48: 0.0699,
  60: 0.0749,
  72: 0.0799,
};

export interface LoanPlan {
  total: number;
  downPayment: number;
  amountFinanced: number;
  termMonths: LoanTerm;
  apr: number;
  monthlyPayment: number;
  totalInterest: number;
  totalOfPayments: number;
  totalCost: number;
}

export const suggestedDown = (total: number) =>
  Math.ceil((total * DEFAULT_DOWN_SHARE) / 100) * 100;

export function loanPlan(
  total: number,
  downPayment: number,
  termMonths: LoanTerm,
): LoanPlan {
  const down = Math.min(Math.max(0, Math.round(downPayment)), total);
  const principal = total - down;
  const apr = APR[termMonths];
  const r = apr / 12;
  const monthlyPayment = Math.round(
    (principal * r) / (1 - (1 + r) ** -termMonths),
  );
  const totalOfPayments = monthlyPayment * termMonths;

  return {
    total,
    downPayment: down,
    amountFinanced: principal,
    termMonths,
    apr,
    monthlyPayment,
    totalInterest: totalOfPayments - principal,
    totalOfPayments,
    totalCost: down + totalOfPayments,
  };
}
