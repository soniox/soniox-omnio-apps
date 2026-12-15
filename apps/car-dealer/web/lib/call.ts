// The conversation as the dealer's screens read it: Omnio's timeline (from the
// shared SDK) merged with the cards this app rendered for its tool calls.
import type { ConversationTranscriptItem, UseConversationReturn } from "@soniox/react";
import type { InteractionGrant } from "../../../../shared/protocol.ts";

/** What the avatar and the captions read of the conversation. */
export type CallView = Pick<UseConversationReturn<InteractionGrant>, "status" | "transcript" | "hearing" | "microphoneMuted">;

/** A tool call the app answered by showing something; `output` is the result Omnio got. */
export interface ToolItem {
  kind: "tool";
  id: string;
  name: string;
  status: "running" | "ok";
  output?: Record<string, unknown>;
}

export type TranscriptItem =
  | { kind: "agent"; id: string; text: string; speaking: boolean; interrupted: boolean }
  | { kind: "user"; id: string; text: string }
  | ToolItem;

/** Delivery tags in Omnio's text, such as "[warm]", are for the voice, not the screen. */
const withoutTags = (text: string) => text.replace(/\[[a-z][a-z \-]*\]\s*/gi, "").trim();

/** Jenna's words; cut off mid-sentence by the customer, they end in "…". */
export const said = (item: { text: string; interrupted: boolean }) => {
  const text = withoutTags(item.text);
  if (!item.interrupted || !text || /[.!?…]["”’)]*$/.test(text)) {
    return text;
  }

  return `${text.replace(/[\s,;:–—-]+$/, "")}…`;
};

export function toolOutput<T>(item: ToolItem): T | undefined {
  return item.status === "ok" ? (item.output as T | undefined) : undefined;
}

/** The calls of the timeline that have a result: a call without one is running. */
const endedCalls = (timeline: readonly ConversationTranscriptItem[]) =>
  new Set(timeline.flatMap((item) => (item.type === "tool_result" ? [item.call_id] : [])));

function fromTimeline(item: ConversationTranscriptItem, cards: Map<string, ToolItem>, ended: Set<string>): TranscriptItem | null {
  switch (item.type) {
    case "agent_output":
      return {
        kind: "agent",
        id: `m${item.id}`,
        text: item.text,
        speaking: item.state === "speaking",
        interrupted: item.state === "cancelled",
      };
    case "user_input":
      return { kind: "user", id: `u${item.id}`, text: item.text };
    case "tool_call":
      return (
        cards.get(item.call_id) ??
        (!ended.has(item.call_id) ? { kind: "tool", id: item.call_id, name: item.name, status: "running" } : null)
      );
    default:
      return null;
  }
}

export const transcript = (timeline: readonly ConversationTranscriptItem[], cards: ToolItem[]) => {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const ended = endedCalls(timeline);

  return timeline.map((item) => fromTimeline(item, byId, ended)).filter((item) => item !== null);
};

export const hearingText = (state: CallView) => `${state.hearing.final}${state.hearing.nonfinal}`.trim();

/** What the avatar shows: Jenna talking, a tool running, or the call connecting. */
export function activity(state: CallView) {
  if (state.status === "connecting") {
    return "connecting";
  }
  const last = state.transcript.findLast((item) => item.type === "agent_output" || item.type === "tool_call" || item.type === "tool_result");
  if (last?.type === "agent_output" && last.state === "speaking") {
    return "speaking";
  }
  if (last?.type === "tool_call" && !endedCalls(state.transcript).has(last.call_id)) {
    return "thinking";
  }

  return "listening";
}
