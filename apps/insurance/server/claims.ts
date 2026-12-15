// The claim system of record, in the app's SQLite file, per visitor: the
// claims filed in the app. The form being filled in lives in the browser
// (localStorage), not here.
import { randomInt } from "node:crypto";
import { join } from "node:path";
import { openAppDb } from "../../../shared/server/index.ts";
import type { ClaimStatus } from "../shared/claims.ts";
import { check, fieldById, isoDate, stillNeeded, type Values } from "../shared/form.ts";
import { policyKey } from "./policies.ts";

interface StoredClaim extends ClaimStatus {
  email: string;
}

const db = openAppDb(
  join(import.meta.dirname, ".."),
  `CREATE TABLE IF NOT EXISTS filed_claims (
     visitor_id TEXT NOT NULL,
     claim_code TEXT NOT NULL,
     claim TEXT NOT NULL,
     claim_values TEXT NOT NULL,
     filed_at INTEGER NOT NULL,
     PRIMARY KEY (visitor_id, claim_code)
   )`,
);

function filedClaims(visitor: string): StoredClaim[] {
  return db
    .prepare("SELECT claim FROM filed_claims WHERE visitor_id = ? ORDER BY filed_at DESC")
    .all(visitor)
    .map((row) => JSON.parse(String(row.claim)) as StoredClaim);
}

function newClaimCode(visitor: string): string {
  const taken = new Set(filedClaims(visitor).map((c) => c.claim_code));
  const year = new Date().getFullYear();
  for (;;) {
    const code = `IC${year}${randomInt(100, 1000)}`;
    if (!taken.has(code)) {
      return code;
    }
  }
}

export type Submission =
  | { submitted: true; claim_code: string; status: ClaimStatus }
  | { submitted: false; still_needed: string[]; invalid: Record<string, string> };

const text = (values: Values, id: string) => String(values[id] ?? "");

/** Check the values as the form does, then file the claim under a new code. */
export function submitClaim(visitor: string, raw: Values): Submission {
  const values: Values = {};
  const invalid: Record<string, string> = {};
  for (const [id, value] of Object.entries(raw)) {
    const field = fieldById(id);
    if (!field) {
      continue;
    }
    const result = check(field, value, new Date());
    if ("error" in result) {
      invalid[id] = result.error;
    } else {
      values[id] = result.value;
    }
  }
  const needed = stillNeeded(values, invalid);
  if (needed.length > 0 || Object.keys(invalid).length > 0) {
    return { submitted: false, still_needed: needed, invalid };
  }
  const code = newClaimCode(visitor);
  const today = isoDate(new Date());
  const claim: StoredClaim = {
    claim_code: code,
    email: text(values, "email"),
    holder: text(values, "full_name"),
    policy_number: text(values, "policy_number"),
    vehicle: `${text(values, "year")} ${text(values, "make")} ${text(values, "model")}, plate ${text(values, "plate")}`,
    accident: `${text(values, "location")}, on ${text(values, "accident_date")}`,
    filed: today,
    stage: "Received",
    summary: "We've received your claim. An adjuster will contact you within one business day.",
    adjuster: null,
    next_step: "An adjuster calls or emails you within one business day",
    payment: null,
    history: [{ date: today, text: "Claim filed by phone" }],
  };
  db.prepare(
    "INSERT INTO filed_claims (visitor_id, claim_code, claim, claim_values, filed_at) VALUES (?, ?, ?, ?, ?)",
  ).run(visitor, code, JSON.stringify(claim), JSON.stringify(values), Date.now());
  const { email: _, ...status } = claim;

  return { submitted: true, claim_code: code, status };
}

export function resetVisitor(visitor: string): void {
  db.prepare("DELETE FROM filed_claims WHERE visitor_id = ?").run(visitor);
}
