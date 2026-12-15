// The agent's tools on the phone line. They are function tools, but on a phone
// call the server holds the WebSocket, so the gateway's conversation (the SDK's
// controller) runs them (`toolHandlers`): nothing reaches the caller's handset but audio.
//
// One tool set for every call: the visitor's calls are one conversation, and a
// resumed interaction keeps the tools it was created with.
import type { ConversationToolHandler } from "@soniox/node";
import type { Tool } from "../../../shared/server/index.ts";
import type { SupportService } from "./service.ts";
import { summarize } from "./service.ts";
import { InteractionToolError } from "@soniox/node";

export interface CallContext {
  visitor: string;
  /** inbound: the customer called the support line. outbound: we called them. */
  kind: "inbound" | "outbound";
  callerNumber: string;
  /** On an outbound call, the ticket we're calling about. */
  ticketId: string | null;
}

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): Tool => ({
  type: "function",
  name,
  description,
  parameters: { type: "object", properties, required, additionalProperties: false },
  timeout_seconds: 15,
});

export const TOOLS: Tool[] = [
  fn(
    "find_service",
    "Look up the service at an address, as it is right now: the plan, whether the line is down, what's wrong and how long the repair takes, and the latest repair ticket there, or one network monitoring opened on the customer's line (open, fixed or closed, who opened it, the callback). Use it at the start of every later call too, before saying anything about a ticket: time has passed since.",
    {
      address: { type: "string", description: "House number and street, exactly as the customer said them. Never guess one." },
      city: { type: "string" },
    },
    ["address", "city"],
  ),
  fn(
    "open_ticket",
    "Open a repair ticket for a line that's down, with a callback when it's fixed. Only after find_service (or when the customer says it's down again after a closed ticket), and after the customer confirmed the callback number. Returns the ticket number and the repair estimate. If a ticket is still open at that address, returns it instead of opening another.",
    {
      address: { type: "string" },
      city: { type: "string" },
      callback_number: { type: "string", description: "Where to call back, digits as confirmed, e.g. +1 415 555 0199" },
      note: { type: "string", description: "What the customer said about the problem, in a sentence" },
    },
    ["address", "city", "callback_number"],
  ),
  fn(
    "resolve_ticket",
    "Record that a fixed line works, once the customer has checked: working true closes the ticket. If it still doesn't work after the two quick things, use hand_over_to_technician instead. Only for a ticket whose status is fixed.",
    {
      ticket_id: { type: "string", description: "The ticket, e.g. SIS-12345. Leave out on a call we made about one ticket." },
      working: { type: "boolean" },
      note: { type: "string", description: "What the customer said, in a sentence" },
    },
    ["working"],
  ),
  fn(
    "hand_over_to_technician",
    "Hand the case over to a human technician: a real person takes it from here and calls the customer back as soon as possible. Only in two cases: the line should be working but isn't for them and the two quick things (router off and on, cable unplugged and plugged back in) didn't help; or the customer is clearly frustrated or angry, or asks for a person. Needs a ticket. Write the summary for the technician: what's wrong and what was tried, so they don't have to ask again. Returns the case.",
    {
      ticket_id: { type: "string", description: "The ticket, e.g. SIS-12345. Leave out on a call we made about one ticket." },
      summary: { type: "string", description: "For the technician: the problem and what was tried, in a sentence or two" },
    },
    ["summary"],
  ),
  fn(
    "hang_up",
    "End the phone call. Use it whenever the call is over: the customer said bye, asked you to end or drop the call, or has nothing more after their issue is handled. Say a short goodbye in the same turn; the line waits for it to play, then disconnects.",
    {},
  ),
];

/** Run one tool for a call; resolves with the result to send back, or throws to send an error. */
export async function runTool(service: SupportService, call: CallContext, name: string, args: Record<string, unknown>) {
  const text = (key: string) => (typeof args[key] === "string" ? (args[key] as string).trim() : "");
  switch (name) {
    case "find_service":
      return service.findService(call.visitor, text("address"), text("city"));
    case "open_ticket": {
      const t = service.openTicket(call.visitor, text("address"), text("city"), text("callback_number"), text("note") || undefined);

      return { ...summarize(t), callback_number: t.callbackNumber, diagnosis: t.diagnosis };
    }
    case "resolve_ticket": {
      const ticketId = text("ticket_id").toUpperCase().replace(/\s+/g, "") || call.ticketId || service.latestFixed(call.visitor)?.ticketId;
      if (!ticketId) {
        throw new InteractionToolError("Which ticket? Look it up with find_service first.");
      }
      return summarize(service.resolveTicket(call.visitor, ticketId, args.working === true, text("note") || undefined));
    }
    case "hand_over_to_technician": {
      const ticketId =
        text("ticket_id").toUpperCase().replace(/\s+/g, "") || call.ticketId || service.latestTicket(call.visitor)?.ticketId;
      if (!ticketId) {
        throw new InteractionToolError("Which ticket? Look it up with find_service first.");
      }
      const t = service.handOver(call.visitor, ticketId, text("summary"));

      return { ...summarize(t), callback_number: t.callbackNumber, handed_over_to: "a human technician" };
    }
    default:
      throw new InteractionToolError(`There is no tool ${name}.`);
  }
}

/** How long `hang_up` waits for the goodbye to finish playing on the handset. */
const HANG_UP_WAIT_MS = 15_000;

/**
 * The handlers of every tool in `TOOLS`, for one call, as the SDK's controller
 * takes them. `hang_up` hangs up through the SDK: once its handler returns, the
 * controller waits until the goodbye has played on the handset (15 s at most),
 * sends the result, then stops the interaction.
 */
export function toolHandlers(service: SupportService, call: CallContext): Record<string, ConversationToolHandler> {
  const handlers: Record<string, ConversationToolHandler> = Object.fromEntries(
    TOOLS.flatMap((t) =>
      t.type === "function" ? [[t.name, (args: Record<string, unknown>) => runTool(service, call, t.name, args)]] : [],
    ),
  );
  handlers.hang_up = (_args, tool) => {
    tool.stopAfterPlayback(HANG_UP_WAIT_MS);

    return "Hung up.";
  };

  return handlers;
}
