// The reset fixture. The support system knows the customer only by their
// phone number: the softphone's caller ID, where we call, and their account.
// It knows no addresses. Whatever full address the caller gives is a home on
// their account whose line is down, so the demo works with any address.

export const CUSTOMER = {
  phone: "+1 510 555 0142",
};

/** What the network shows for a line that's down. */
export const FAULT = {
  plan: "Fiber 500",
  diagnosis: "No signal from the street cabinet serving this address since this morning. A technician is assigned.",
  eta: "within three hours",
};

/** Ticket numbers in each sandbox start here. */
export const FIRST_TICKET = 48213;

/** The technician "fixes" the line this many seconds after the ticket opens (adjustable in the demo controls). */
export const DEFAULT_FIX_AFTER_S = 40;

/** An unanswered callback stops ringing after this long. */
export const RING_TIMEOUT_MS = 30_000;
