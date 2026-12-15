// Where the DebugPanel's links to the docs lead: the API reference of each message.
import type { DebugRow } from "./debug-feed.ts";
import { docsUrl } from "./showcase-env.ts";

/** A link to the API reference: what it is of, and its path in the docs. */
export type DocLink = { label: string; path: string };

const REFERENCE = "/api-reference/interactions/websocket-api";

/** The messages the reference describes, by direction: a message it doesn't gets no link. */
const DOCUMENTED = {
  out: new Set(["create", "resume", "position", "user_text", "event", "state", "tool_result", "stop_agent_output", "stop"]),
  in: new Set([
    "interaction_ready",
    "interaction_ended",
    "error",
    "message_rejected",
    "user_hearing",
    "user_input",
    "event_recorded",
    "user_text_rejected",
    "event_rejected",
    "state_rejected",
    "agent_output_start",
    "agent_output_text",
    "agent_output_audio",
    "agent_output_text_end",
    "agent_output_end",
    "agent_output_cancel",
    "agent_output_heard",
    "tool_start",
    "tool_call",
    "tool_pending",
    "tool_cancel",
    "tool_result",
    "playback_position",
    "ice_restart",
  ]),
};

/** The reference of a message: `out` the client sends it, `in` the server does. */
export function messageDoc(dir: "in" | "out", type: string): DocLink | null {
  if (!DOCUMENTED[dir].has(type)) return null;
  // Both sides have a `tool_result`: the page numbers the second heading, the server's.
  return { label: type, path: `${REFERENCE}#${dir === "in" && type === "tool_result" ? "tool_result-1" : type}` };
}

/** The reference of the messages behind a row of the timeline. */
export function rowDocs(row: DebugRow): DocLink[] {
  const links = (...found: (DocLink | null)[]) => found.filter((link) => link !== null);
  switch (row.kind) {
    case "status":
    case "error":
      return links(row.message ? messageDoc("in", row.message) : null);
    case "state":
      return links(
        row.initial
          ? { label: "initial_state", path: "/api-reference/interactions/create_interaction#initial_state" }
          : messageDoc("out", "state"),
        row.refused ? messageDoc("in", "state_rejected") : null,
      );
    case "event_sent":
      return links(messageDoc("out", "event"));
  }
  switch (row.item.type) {
    case "user_input":
      return links(messageDoc("in", "user_input"));
    case "agent_output":
      return links(messageDoc("in", "agent_output_start"), row.item.state === "cancelled" ? messageDoc("in", "agent_output_cancel") : null);
    case "interruption":
      return links(messageDoc("in", "agent_output_cancel"));
    case "event":
      return links(messageDoc("in", "event_recorded"));
    case "tool_call":
      // Only a tool this client runs comes as a `tool_call`.
      return links(messageDoc("in", row.runBy === "function" ? "tool_call" : "tool_start"), row.result ? messageDoc("in", "tool_result") : null);
    case "tool_result":
      return links(messageDoc("in", "tool_result"));
    default:
      return [];
  }
}

/** The address of a link, in this deployment's docs. */
export const docHref = ({ path }: DocLink): string => docsUrl() + path;
