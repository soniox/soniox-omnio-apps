import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { DEFAULT_FIX_AFTER_S, RING_TIMEOUT_MS } from "../fixtures/seed.ts";
import { parseAddress, SupportError, SupportService } from "../server/service.ts";

function setup() {
  let now = new Date("2026-11-23T17:00:00Z");
  const service = new SupportService(new DatabaseSync(":memory:"), () => now);

  return { service, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}

const rejects = (fn: () => unknown, code: string) =>
  assert.throws(fn, (e: unknown) => e instanceof SupportError && e.code === code);

test("addresses are read the way people say them", () => {
  assert.deepEqual(parseAddress("48 Linden Street"), { number: "48", street: "linden" });
  assert.deepEqual(parseAddress("48 linden st."), { number: "48", street: "linden" });
  assert.equal(parseAddress("Linden Street"), null);
});

test("the system knows only the customer's number, and any full address has a line that's down", () => {
  const { service } = setup();
  assert.deepEqual(service.state("v").customer, { phone: "+1 510 555 0142" });
  for (const [address, city] of [["48 linden st", "Oakland"], ["17 Ocean View Drive", "Santa Cruz"], ["1200 Harrison Street", "Oakland"]]) {
    const lookup = service.findService("v", address, city);
    assert.equal(lookup.found, true);
    assert.equal(lookup.line, "down");
    assert.equal(lookup.ticket, null);
  }
  assert.equal(service.findService("v", "48 linden st", "oakland").address, "48 Linden St");
  assert.equal(service.findService("v", "Linden Street", "Oakland").found, false);
  assert.equal(service.findService("v", "48 Linden Street", "").found, false);
});

test("one open ticket per address; opening again returns it", () => {
  const { service } = setup();
  const first = service.openTicket("v", "48 Linden Street", "Oakland", "+1 510 555 0142", "No internet since this morning");
  assert.equal(first.ticketId, "SIS-48213");
  assert.equal(first.callbackNumber, "+15105550142");
  assert.equal(service.openTicket("v", "48 linden st", "Oakland", "+1 510 555 0142").ticketId, "SIS-48213");
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").ticket?.ticket_id, "SIS-48213");
});

test("when the technician fixes the line, the internet comes back; the callback waits for Outbound", () => {
  const { service, advance } = setup();
  service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  advance(DEFAULT_FIX_AFTER_S * 1000 - 1);
  assert.equal(service.state("v").tickets[0]?.status, "open");
  advance(2);
  const state = service.state("v");
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").line, "restored");
  assert.equal(state.tickets[0]?.status, "fixed");
  assert.equal(state.incoming, null);
  service.callNow("v");
  assert.deepEqual(service.state("v").incoming, { ticketId: "SIS-48213", from: "Soniox Broadband" });
});

test("Outbound with an open ticket fixes it and rings; with none, monitoring opens one on the account", () => {
  const { service } = setup();
  const { ticketId } = service.openTicket("v", "200 Main Street", "Berkeley", "+15105550142");
  assert.equal(service.callNow("v").ticketId, ticketId);
  assert.equal(service.state("v").tickets[0]?.status, "fixed");

  const fresh = setup().service;
  const ticket = fresh.callNow("w");
  assert.equal(ticket.address, "", "monitoring knows the account, not the address");
  assert.equal(ticket.callbackNumber, "+15105550142");
  assert.equal(ticket.status, "fixed");
  assert.equal(fresh.state("w").incoming?.ticketId, ticket.ticketId);
  assert.equal(fresh.callNow("w").ticketId, ticket.ticketId, "ringing again returns the same call");
});

test("an unanswered callback is missed, and can ring again", () => {
  const { service, advance } = setup();
  const { ticketId } = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  service.callNow("v");
  advance(RING_TIMEOUT_MS);
  assert.equal(service.state("v").tickets[0]?.callback, "missed");
  assert.equal(service.state("v").incoming, null);
  service.ringAgain("v", ticketId);
  assert.equal(service.state("v").incoming?.ticketId, ticketId);
});

test("on the callback: working resolves the ticket; not working reopens it and the line is down again", () => {
  const { service } = setup();
  const { ticketId } = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  service.callNow("v");
  assert.equal(service.answerCallback("v").ticketId, ticketId);
  rejects(() => service.answerCallback("v"), "no_call");

  const reopened = service.resolveTicket("v", ticketId, false, "Router still red");
  assert.equal(reopened.status, "reopened");
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").line, "down");

  service.callNow("v");
  service.answerCallback("v");
  const resolved = service.resolveTicket("v", ticketId, true);
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.callback, "done");
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").line, "restored");
  rejects(() => service.resolveTicket("v", ticketId, true), "not_fixed");
});

test("reset restores one visitor's seed only", () => {
  const { service } = setup();
  service.openTicket("a", "48 Linden Street", "Oakland", "+15105550142");
  service.openTicket("b", "48 Linden Street", "Oakland", "+15105550142");
  service.reset("a");
  assert.equal(service.state("a").tickets.length, 0);
  assert.equal(service.state("b").tickets.length, 1);
  assert.equal(service.openTicket("a", "48 Linden Street", "Oakland", "+15105550142").ticketId, "SIS-48213");
});

test("a proactive call: no ticket yet, so network monitoring opens one, already fixed; the address the customer gives later goes on it", () => {
  const { service } = setup();
  const ticket = service.callNow("v");
  assert.equal(ticket.source, "detected");
  assert.equal(ticket.status, "fixed");
  const lookup = service.findService("v", "17 Ocean View Drive", "Santa Cruz");
  assert.equal(lookup.ticket?.ticket_id, ticket.ticketId);
  assert.equal(lookup.ticket?.opened_by, "network monitoring");
  assert.equal(lookup.line, "restored");
  assert.equal(service.state("v").tickets[0]?.address, "17 Ocean View Drive");
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").ticket, null, "another address is another home");
});

test("a later call sees what happened: closed tickets stay visible, and a new outage opens a new ticket", () => {
  const { service } = setup();
  const { ticketId } = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  service.callNow("v");
  service.answerCallback("v");
  service.resolveTicket("v", "sis 48213", true);
  const lookup = service.findService("v", "48 Linden Street", "Oakland");
  assert.equal(lookup.ticket?.ticket_id, ticketId);
  assert.equal(lookup.ticket?.status, "resolved");
  const again = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142", "Down again");
  assert.equal(again.ticketId, "SIS-48214");
});

test("not working after the fix: the technician goes back, and the next call knows it's the second visit", () => {
  const { service } = setup();
  const { ticketId } = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  service.callNow("v");
  service.answerCallback("v");
  assert.equal(service.resolveTicket("v", ticketId, false).visits, 2);
  assert.equal(service.callNow("v").visits, 2);
});

test("the conversation: each connected call becomes the one to resume; reset forgets it", () => {
  const { service } = setup();
  assert.deepEqual(service.conversation("v"), { interactionId: null, calls: 0, version: "" });
  service.saveConversation("v", "first");
  service.saveConversation("v", "second");
  assert.deepEqual(service.conversation("v"), { interactionId: "second", calls: 2, version: "" });
  assert.equal(service.state("v").conversation.calls, 2);
  service.reset("v");
  assert.deepEqual(service.conversation("v"), { interactionId: null, calls: 0, version: "" });
});

test("hand-over: the fix didn't work, so a human technician takes the case, and callbacks leave it alone", () => {
  const { service } = setup();
  const { ticketId } = service.openTicket("v", "48 Linden Street", "Oakland", "+15105550142");
  service.callNow("v");
  service.answerCallback("v");
  rejects(() => service.handOver("v", ticketId, "  "), "summary_missing");
  const t = service.handOver("v", ticketId, "Still no internet after the fix; router restarted twice.");
  assert.equal(t.status, "escalated");
  assert.match(t.handover?.summary ?? "", /router restarted/);
  assert.equal(service.findService("v", "48 Linden Street", "Oakland").ticket?.status, "escalated");
  assert.equal(service.handOver("v", ticketId, "again").handover?.summary, t.handover?.summary, "handing over twice changes nothing");
  // Outbound doesn't call about a case a person has: it rings about something new.
  assert.notEqual(service.callNow("v").ticketId, ticketId);
});
