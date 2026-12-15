// The support system: service lookups, tickets, the technician's fix and the
// callback, per visitor (sandbox), in SQLite. The phone gateway's tools, the
// routes and the tests all go through this class. Time is injectable, so
// tests can move the clock instead of waiting for the technician.
import { InteractionToolError } from "@soniox/node";
import type { DatabaseSync } from "node:sqlite";
import { CUSTOMER, DEFAULT_FIX_AFTER_S, FAULT, FIRST_TICKET, RING_TIMEOUT_MS } from "../fixtures/seed.ts";
import type { Snapshot, Ticket } from "../shared/types.ts";

export class SupportError extends InteractionToolError {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS sandboxes (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  next_ticket INTEGER NOT NULL,
  fix_after_s INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  sandbox_id TEXT PRIMARY KEY,
  interaction_id TEXT NOT NULL,
  calls INTEGER NOT NULL,
  version TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tickets (
  sandbox_id TEXT NOT NULL,
  ticket_id TEXT NOT NULL,
  ticket TEXT NOT NULL,
  PRIMARY KEY (sandbox_id, ticket_id)
);
`;

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

const STREET_WORDS = new Set(["street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "drive", "dr", "lane", "ln", "way", "court", "ct", "place", "pl"]);

/** House number and the street's name, from what the caller said, e.g. "forty-eight Linden St." → 48, linden. */
export function parseAddress(address: string) {
  const parts = words(address);
  const number = parts.find((w) => /^\d+[a-z]?$/.test(w));
  const name = parts.find((w) => !/^\d/.test(w) && !STREET_WORDS.has(w));

  return number && name ? { number, street: name } : null;
}

const titleCase = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase()).trim();

export interface Lookup {
  found: boolean;
  reason?: string;
  address?: string;
  city?: string;
  plan?: string;
  line?: "down" | "restored";
  diagnosis?: string;
  eta?: string;
  /** The latest ticket at this address (or one network monitoring opened on the account), resolved or not, so a later call knows what happened. */
  ticket?: TicketSummary | null;
}

export interface TicketSummary {
  ticket_id: string;
  status: string;
  meaning: string;
  opened_by: "the customer" | "network monitoring";
  opened_at: string;
  fixed_at: string | null;
  resolved_at: string | null;
  eta: string;
  technician_visits: number;
  callback: string;
  handed_over?: string;
}

const clock = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) : null;

const MEANING: Record<Ticket["status"], string> = {
  open: "The technician is working on it; not fixed yet.",
  reopened: "The first fix didn't hold; the technician went back and is working on it.",
  fixed: "The technician says it's fixed, but the customer hasn't confirmed it works yet.",
  resolved: "Fixed and confirmed working by the customer. Closed.",
  escalated: "Handed over to a human technician, who will call the customer back as soon as possible. Nothing more to do here.",
};

export function summarize(t: Ticket): TicketSummary {
  return {
    ticket_id: t.ticketId,
    status: t.status,
    meaning: MEANING[t.status],
    opened_by: t.source === "detected" ? "network monitoring" : "the customer",
    opened_at: clock(t.openedAt) as string,
    fixed_at: clock(t.fixedAt),
    resolved_at: clock(t.resolvedAt),
    eta: t.eta,
    technician_visits: t.visits,
    ...(t.handover ? { handed_over: `To a human technician at ${clock(t.handover.at)}: ${t.handover.summary}` } : {}),
    callback: t.status === "escalated" ? "a technician (a person) will call back as soon as possible" : {
      pending: "not called yet",
      ringing: "ringing now",
      answered: "on the phone now",
      missed: "we called, nobody answered",
      done: "done",
    }[t.callback],
  };
}

export class SupportService {
  private listeners = new Set<(sandbox: string) => void>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {
    db.exec(SCHEMA);
    // Databases from before the version column.
    try {
      db.exec("ALTER TABLE conversations ADD COLUMN version TEXT NOT NULL DEFAULT ''");
    } catch {
      // Already there.
    }
  }

  /** Be told when a sandbox changed (the routes push a fresh snapshot to the browser). */
  onChange(listener: (sandbox: string) => void) {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private changed(sandbox: string) {
    this.db.prepare("UPDATE sandboxes SET revision = revision + 1 WHERE id = ?").run(sandbox);
    for (const listener of this.listeners) {
      listener(sandbox);
    }
  }

  private ensure(sandbox: string) {
    this.db
      .prepare("INSERT OR IGNORE INTO sandboxes (id, revision, next_ticket, fix_after_s) VALUES (?, 1, ?, ?)")
      .run(sandbox, FIRST_TICKET, DEFAULT_FIX_AFTER_S);
  }

  private box(sandbox: string) {
    this.ensure(sandbox);

    return this.db.prepare("SELECT * FROM sandboxes WHERE id = ?").get(sandbox) as {
      revision: number;
      next_ticket: number;
      fix_after_s: number;
    };
  }

  private tickets(sandbox: string): Ticket[] {
    return this.db
      .prepare("SELECT ticket FROM tickets WHERE sandbox_id = ? ORDER BY ticket_id DESC")
      .all(sandbox)
      .map((row) => ({ source: "caller", visits: 1, ...JSON.parse(String(row.ticket)) }) as Ticket);
  }

  private save(sandbox: string, ticket: Ticket) {
    this.db
      .prepare(
        "INSERT INTO tickets (sandbox_id, ticket_id, ticket) VALUES (?, ?, ?) ON CONFLICT (sandbox_id, ticket_id) DO UPDATE SET ticket = excluded.ticket",
      )
      .run(sandbox, ticket.ticketId, JSON.stringify(ticket));
  }

  private ticket(sandbox: string, ticketId: string) {
    // "SIS-48213", "sis 48213", "48213": all the same ticket.
    const key = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^SIS/, "");
    const ticket = this.tickets(sandbox).find((t) => key(t.ticketId) === key(ticketId));
    if (!ticket) {
      throw new SupportError("ticket_not_found", `There is no ticket ${ticketId}.`, 404);
    }

    return ticket;
  }

  // ── Time: the technician's fix and the ringing callback ──────────────────

  /**
   * Apply whatever time has made due: fixes, and callbacks nobody answered.
   * Safe to call any time. A fix doesn't ring the caller by itself: the
   * callback starts when the page switches to Outbound (callNow).
   */
  tick(sandbox: string) {
    const now = this.now();
    let changed = false;
    for (const ticket of this.tickets(sandbox).reverse()) {
      if ((ticket.status === "open" || ticket.status === "reopened") && new Date(ticket.fixDueAt) <= now) {
        this.markFixed(ticket, now);
        this.save(sandbox, ticket);
        changed = true;
      } else if (
        ticket.callback === "ringing" &&
        ticket.ringStartedAt &&
        now.getTime() - new Date(ticket.ringStartedAt).getTime() >= RING_TIMEOUT_MS
      ) {
        ticket.callback = "missed";
        ticket.notes.push("Callback not answered.");
        this.save(sandbox, ticket);
        changed = true;
      }
    }
    if (changed) {
      this.changed(sandbox);
    }
    this.schedule(sandbox);
  }

  /** Wake up when the next fix or ring timeout is due. */
  private schedule(sandbox: string) {
    clearTimeout(this.timers.get(sandbox));
    const due = this.tickets(sandbox).flatMap((t) => [
      ...(t.status === "open" || t.status === "reopened" ? [new Date(t.fixDueAt).getTime()] : []),
      ...(t.callback === "ringing" && t.ringStartedAt ? [new Date(t.ringStartedAt).getTime() + RING_TIMEOUT_MS] : []),
    ]);
    if (due.length === 0) {
      return;
    }
    const wait = Math.max(50, Math.min(...due) - this.now().getTime() + 20);
    this.timers.set(sandbox, setTimeout(() => this.tick(sandbox), wait).unref());
  }

  // ── Reads ────────────────────────────────────────────────────────────────

  state(sandbox: string): Snapshot {
    this.tick(sandbox);
    const box = this.box(sandbox);
    const tickets = this.tickets(sandbox);
    const ringing = tickets.find((t) => t.callback === "ringing");

    return {
      revision: box.revision,
      customer: { ...CUSTOMER },
      tickets,
      incoming: ringing ? { ticketId: ringing.ticketId, from: "Soniox Broadband" } : null,
      controls: { fixAfterSeconds: box.fix_after_s },
      conversation: this.conversation(sandbox),
    };
  }

  /**
   * What the support system knows about the service at an address. Any full
   * address is a home on the customer's account, and its line is down until a
   * technician fixes it.
   */
  findService(sandbox: string, address: string, city: string): Lookup {
    this.tick(sandbox);
    const parsed = parseAddress(address);
    if (!parsed) {
      return { found: false, reason: "Need the house number and the street name." };
    }
    if (words(city).length === 0) {
      return { found: false, reason: "Need the city as well." };
    }
    const where = { address: titleCase(address), city: titleCase(city) };
    let latest = this.ticketAt(sandbox, address);
    if (!latest) {
      // Network monitoring opened a ticket on the account without an address: now we know where it is.
      latest = this.tickets(sandbox).find((t) => !t.address);
      if (latest) {
        Object.assign(latest, where);
        this.save(sandbox, latest);
        this.changed(sandbox);
      }
    }

    // Once a technician has fixed it, the network shows the line back up.
    const restored = latest && (latest.status === "fixed" || latest.status === "resolved");

    return {
      found: true,
      ...where,
      plan: FAULT.plan,
      line: restored ? "restored" : "down",
      diagnosis: restored ? `Back up since ${clock(latest!.fixedAt)}, after: ${FAULT.diagnosis}` : FAULT.diagnosis,
      eta: FAULT.eta,
      ticket: latest ? summarize(latest) : null,
    };
  }

  /** The newest ticket, any status. */
  latestTicket(sandbox: string) {
    return this.tickets(sandbox)[0];
  }

  /** The newest ticket waiting for the customer's confirmation. */
  latestFixed(sandbox: string) {
    return this.tickets(sandbox).find((t) => t.status === "fixed");
  }

  /** The newest ticket at an address, any status. */
  private ticketAt(sandbox: string, address: string) {
    const parsed = parseAddress(address);
    if (!parsed) {
      return undefined;
    }

    return this.tickets(sandbox).find(
      (t) => parseAddress(t.address)?.number === parsed.number && parseAddress(t.address)?.street === parsed.street,
    );
  }

  // ── Writes ───────────────────────────────────────────────────────────────

  /** Open a repair ticket with a callback. One open ticket per address: asking again returns it. */
  openTicket(sandbox: string, address: string, city: string, callbackNumber: string, note?: string) {
    const lookup = this.findService(sandbox, address, city);
    if (!lookup.found) {
      throw new SupportError("address_incomplete", lookup.reason ?? "Need the full address.", 400);
    }
    if (lookup.ticket && lookup.ticket.status !== "resolved") {
      return this.ticket(sandbox, lookup.ticket.ticket_id);
    }
    const digits = callbackNumber.replace(/[^\d+]/g, "");
    if (digits.replace(/\D/g, "").length < 7) {
      throw new SupportError("bad_callback_number", "The callback number needs at least seven digits.", 400);
    }

    return this.createTicket(sandbox, {
      source: "caller",
      address: lookup.address as string,
      city: lookup.city as string,
      callbackNumber: digits,
      notes: note ? [`Caller: ${note}`] : [],
    });
  }

  private createTicket(sandbox: string, fields: Pick<Ticket, "source" | "address" | "city" | "callbackNumber" | "notes">) {
    const box = this.box(sandbox);
    const now = this.now();
    const ticket: Ticket = {
      ticketId: `SIS-${box.next_ticket}`,
      visits: 1,
      status: "open",
      diagnosis: FAULT.diagnosis,
      eta: FAULT.eta,
      callback: "pending",
      openedAt: now.toISOString(),
      fixDueAt: new Date(now.getTime() + box.fix_after_s * 1000).toISOString(),
      fixedAt: null,
      resolvedAt: null,
      ringStartedAt: null,
      ...fields,
    };
    this.db.prepare("UPDATE sandboxes SET next_ticket = next_ticket + 1 WHERE id = ?").run(sandbox);
    this.save(sandbox, ticket);
    this.changed(sandbox);
    this.schedule(sandbox);

    return ticket;
  }

  private markFixed(ticket: Ticket, now: Date) {
    ticket.status = "fixed";
    ticket.fixedAt = now.toISOString();
    ticket.notes.push("Technician restored the line.");
  }

  /**
   * Outbound: Soniox Broadband calls the caller back now. About the
   * newest unresolved ticket (fixed on the spot if the technician isn't done
   * yet), or, if there is none, about an outage network monitoring found on
   * the customer's line.
   */
  callNow(sandbox: string) {
    this.tick(sandbox);
    const ringing = this.tickets(sandbox).find((t) => t.callback === "ringing");
    if (ringing) {
      return ringing;
    }
    // A case with a human technician isn't the agent's to call about.
    const ticket = this.tickets(sandbox).find((t) => t.status !== "resolved" && t.status !== "escalated") ?? this.detectOutage(sandbox);
    const now = this.now();
    if (ticket.status !== "fixed") {
      this.markFixed(ticket, now);
    }
    ticket.callback = "ringing";
    ticket.ringStartedAt = now.toISOString();
    this.save(sandbox, ticket);
    this.changed(sandbox);
    this.schedule(sandbox);

    return ticket;
  }

  /**
   * Network monitoring spotted an outage on the customer's line before anyone
   * called, and the technician has already fixed it: the proactive call's
   * ticket. Monitoring knows the account (the phone number), not the address;
   * the address is filled in when the customer gives it (findService).
   */
  private detectOutage(sandbox: string) {
    return this.createTicket(sandbox, {
      source: "detected",
      address: "",
      city: "",
      callbackNumber: CUSTOMER.phone.replace(/[^\d+]/g, ""),
      notes: ["Network monitoring detected the outage."],
    });
  }

  // ── The conversation: one per visitor, resumed by every call ──────────────

  conversation(sandbox: string) {
    const row = this.db
      .prepare("SELECT interaction_id, calls, version FROM conversations WHERE sandbox_id = ?")
      .get(sandbox) as { interaction_id: string; calls: number; version: string } | undefined;

    return { interactionId: row?.interaction_id ?? null, calls: row?.calls ?? 0, version: row?.version ?? "" };
  }

  /** A call connected: it's now the latest interaction of the conversation, and the next call resumes it. */
  saveConversation(sandbox: string, interactionId: string, version = "") {
    this.db
      .prepare(
        `INSERT INTO conversations (sandbox_id, interaction_id, calls, version) VALUES (?, ?, 1, ?)
         ON CONFLICT (sandbox_id) DO UPDATE SET interaction_id = excluded.interaction_id, version = excluded.version,
           calls = CASE WHEN conversations.version = excluded.version THEN calls + 1 ELSE 1 END`,
      )
      .run(sandbox, interactionId, version);
    this.changed(sandbox);
  }

  /** The technician finishes now (demo control). */
  fixNow(sandbox: string, ticketId: string) {
    const ticket = this.ticket(sandbox, ticketId);
    if (ticket.status !== "open" && ticket.status !== "reopened") {
      throw new SupportError("not_open", `Ticket ${ticket.ticketId} is ${ticket.status}.`);
    }
    ticket.fixDueAt = this.now().toISOString();
    this.save(sandbox, ticket);
    this.tick(sandbox);

    return this.ticket(sandbox, ticketId);
  }

  /** The caller picked up the callback. */
  answerCallback(sandbox: string) {
    this.tick(sandbox);
    const ticket = this.tickets(sandbox).find((t) => t.callback === "ringing");
    if (!ticket) {
      throw new SupportError("no_call", "Nobody is calling.", 404);
    }
    ticket.callback = "answered";
    this.save(sandbox, ticket);
    this.changed(sandbox);

    return ticket;
  }

  declineCallback(sandbox: string) {
    const ticket = this.tickets(sandbox).find((t) => t.callback === "ringing");
    if (ticket) {
      ticket.callback = "missed";
      ticket.notes.push("Callback declined.");
      this.save(sandbox, ticket);
      this.changed(sandbox);
    }
  }

  /** Ring the caller again about a fixed ticket (demo control, and after a missed callback). */
  ringAgain(sandbox: string, ticketId: string) {
    const ticket = this.ticket(sandbox, ticketId);
    if (ticket.status !== "fixed") {
      throw new SupportError("not_fixed", `Ticket ${ticket.ticketId} isn't fixed yet.`);
    }
    if (this.tickets(sandbox).some((t) => t.callback === "ringing")) {
      throw new SupportError("busy", "A callback is already ringing.");
    }
    ticket.callback = "ringing";
    ticket.ringStartedAt = this.now().toISOString();
    this.save(sandbox, ticket);
    this.changed(sandbox);
    this.schedule(sandbox);

    return ticket;
  }

  /** On the callback: the caller confirms it works (resolved) or not (reopened, the technician goes back). */
  resolveTicket(sandbox: string, ticketId: string, working: boolean, note?: string) {
    const ticket = this.ticket(sandbox, ticketId);
    if (ticket.status !== "fixed") {
      throw new SupportError("not_fixed", `Ticket ${ticket.ticketId} is ${ticket.status}, not fixed.`);
    }
    const now = this.now();
    if (working) {
      ticket.status = "resolved";
      ticket.resolvedAt = now.toISOString();
      ticket.callback = "done";
      ticket.notes.push(note ? `Confirmed working: ${note}` : "Caller confirmed it works.");
    } else {
      ticket.status = "reopened";
      ticket.visits += 1;
      ticket.callback = "pending";
      ticket.fixedAt = null;
      ticket.fixDueAt = new Date(now.getTime() + this.box(sandbox).fix_after_s * 1000).toISOString();
      ticket.notes.push(note ? `Still not working: ${note}` : "Caller says it still doesn't work.");
    }
    this.save(sandbox, ticket);
    this.changed(sandbox);
    this.schedule(sandbox);

    return ticket;
  }

  /**
   * The automated fix didn't work and restarting the router didn't help: a
   * human technician takes the case over and calls the customer back. The
   * summary says what's wrong and what was tried, so they don't ask again.
   */
  handOver(sandbox: string, ticketId: string, summary: string) {
    const ticket = this.ticket(sandbox, ticketId);
    if (ticket.status === "escalated") {
      return ticket;
    }
    if (!summary.trim()) {
      throw new SupportError("summary_missing", "Write a short summary for the technician: what's wrong and what was tried.", 400);
    }
    ticket.status = "escalated";
    ticket.callback = "pending";
    ticket.ringStartedAt = null;
    ticket.handover = { at: this.now().toISOString(), summary: summary.trim() };
    ticket.notes.push(`Handed over to a technician: ${summary.trim()}`);
    this.save(sandbox, ticket);
    this.changed(sandbox);

    return ticket;
  }

  setFixAfter(sandbox: string, seconds: number) {
    this.ensure(sandbox);
    this.db.prepare("UPDATE sandboxes SET fix_after_s = ? WHERE id = ?").run(Math.max(5, Math.min(600, seconds)), sandbox);
    this.changed(sandbox);
  }

  reset(sandbox: string) {
    this.ensure(sandbox);
    clearTimeout(this.timers.get(sandbox));
    this.db.prepare("DELETE FROM tickets WHERE sandbox_id = ?").run(sandbox);
    this.db.prepare("DELETE FROM conversations WHERE sandbox_id = ?").run(sandbox);
    this.db
      .prepare("UPDATE sandboxes SET next_ticket = ?, fix_after_s = ? WHERE id = ?")
      .run(FIRST_TICKET, DEFAULT_FIX_AFTER_S, sandbox);
    this.changed(sandbox);
  }
}
