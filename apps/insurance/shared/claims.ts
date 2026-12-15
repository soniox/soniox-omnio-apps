// A claim's status as the status check shows it, for the assistant and the screen alike.
export const STAGES = ["Received", "Under review", "Inspection", "Decision", "Paid"] as const;
export type Stage = (typeof STAGES)[number];

export interface ClaimStatus {
  claim_code: string;
  holder: string;
  policy_number: string;
  vehicle: string;
  accident: string;
  filed: string;
  stage: Stage;
  summary: string;
  adjuster: string | null;
  next_step: string | null;
  payment: string | null;
  history: { date: string; text: string }[];
}

/** Claim codes look like IC2026123: "IC", the year it was filed, and three digits. */
export const claimCodeKey = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
