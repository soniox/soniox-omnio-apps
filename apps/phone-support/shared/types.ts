// Domain types for the internet support line, shared by server, browser and tests.

export interface Customer {
  /** The customer's number: the softphone's caller ID, their account, and where the callback goes. */
  phone: string;
}

/** escalated: handed over to a human technician, who calls the customer; the agent no longer works it. */
export type TicketStatus = "open" | "fixed" | "resolved" | "reopened" | "escalated";
export type CallbackStatus = "pending" | "ringing" | "answered" | "missed" | "done";

export interface Ticket {
  ticketId: string;
  /** Who opened it: the customer on the phone, or network monitoring (a proactive call). */
  source: "caller" | "detected";
  /** Technician visits so far; more than one means the fix didn't hold the first time. */
  visits: number;
  /** Empty on a ticket network monitoring opened: it knows the account, not the address. */
  address: string;
  city: string;
  status: TicketStatus;
  diagnosis: string;
  eta: string;
  callbackNumber: string;
  callback: CallbackStatus;
  openedAt: string;
  fixDueAt: string;
  fixedAt: string | null;
  resolvedAt: string | null;
  ringStartedAt: string | null;
  /** When the agent handed it to a human technician: what's wrong and what was tried. */
  handover?: { at: string; summary: string };
  notes: string[];
}

export interface Snapshot {
  revision: number;
  customer: Customer;
  tickets: Ticket[];
  /** The callback ringing on the softphone right now, if any. */
  incoming: { ticketId: string; from: string } | null;
  controls: { fixAfterSeconds: number };
  /** The visitor's one ongoing conversation with the agent: every call resumes it. */
  conversation: { interactionId: string | null; calls: number };
}

/** What the phone shows: the support line's name and number. */
export const SUPPORT_LINE = { name: "Soniox Broadband support", number: "1-999-999-9999" } as const;
