// What the dealership remembers about each call, in the app's SQLite file:
// the price on the table per car (and how often the manager was asked), the
// agreed car, the loan plan, the customer's details and the test drive. One
// row per call, namespaced by visitor, so each browser has its own sandbox.
import { join } from "node:path";
import { openAppDb } from "../../../shared/server/index.ts";
import type { Customer, TestDrive } from "../shared/cars.ts";
import type { LoanTerm } from "../shared/financing.ts";

export interface CallState {
  prices: Record<number, { price: number; rounds: number }>;
  agreedCar?: number;
  financing?: { carId: number; downPayment: number; termMonths: LoanTerm };
  customer: Customer;
  testDrive?: TestDrive;
}

const db = openAppDb(
  join(import.meta.dirname, ".."),
  `CREATE TABLE IF NOT EXISTS calls (
     visitor_id TEXT NOT NULL,
     interaction_id TEXT NOT NULL,
     started_at INTEGER NOT NULL,
     state TEXT NOT NULL,
     PRIMARY KEY (visitor_id, interaction_id)
   )`,
);

export function startCall(visitor: string, interactionId: string): void {
  const fresh: CallState = { prices: {}, customer: {} };
  db.prepare("INSERT OR IGNORE INTO calls (visitor_id, interaction_id, started_at, state) VALUES (?, ?, ?, ?)").run(
    visitor,
    interactionId,
    Date.now(),
    JSON.stringify(fresh),
  );
}

/** The interaction that resumes a call takes over its state. */
export function continueCall(visitor: string, previousId: string, interactionId: string): void {
  startCall(visitor, interactionId);
  const state = load(visitor, previousId);
  if (state) {
    updateCall(visitor, interactionId, (fresh) => Object.assign(fresh, state));
  }
}

function load(visitor: string, interactionId: string): CallState | undefined {
  const row = db
    .prepare("SELECT state FROM calls WHERE visitor_id = ? AND interaction_id = ?")
    .get(visitor, interactionId);

  return row ? (JSON.parse(String(row.state)) as CallState) : undefined;
}

export const hasCall = (visitor: string, interactionId: string) => load(visitor, interactionId) !== undefined;

/** Read the call, let `change` update it, save it. Synchronous, so two tool calls never interleave. */
export function updateCall<T>(visitor: string, interactionId: string, change: (state: CallState) => T): T {
  const state = load(visitor, interactionId);
  if (!state) {
    throw new Error("Unknown call");
  }
  const result = change(state);
  db.prepare("UPDATE calls SET state = ? WHERE visitor_id = ? AND interaction_id = ?").run(
    JSON.stringify(state),
    visitor,
    interactionId,
  );

  return result;
}

/** The test drive booked on the visitor's latest call that booked one. */
export function latestTestDrive(visitor: string): TestDrive | null {
  const rows = db.prepare("SELECT state FROM calls WHERE visitor_id = ? ORDER BY started_at DESC").all(visitor);
  for (const row of rows) {
    const { testDrive } = JSON.parse(String(row.state)) as CallState;
    if (testDrive) {
      return testDrive;
    }
  }

  return null;
}

export function resetVisitor(visitor: string): void {
  db.prepare("DELETE FROM calls WHERE visitor_id = ?").run(visitor);
}
