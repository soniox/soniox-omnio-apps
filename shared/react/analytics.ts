// Usage events. Each app reports the one thing only it knows, that the visitor reached its
// goal, with `trackGoal`, and passes its conversation to `useConversationTracking`. The
// showcase itself reports which app was opened, and the DebugPanel which of its tabs are
// looked at. Nothing receives them here: every function in this file does nothing unless a
// sender is set, so an app runs the same either way.
import type { ConversationEndInfo, ConversationLogEntry } from "@soniox/client";
import type { UseConversationReturn } from "@soniox/react";
import { useEffect } from "react";
import { toolRunBy } from "./grant.ts";
import { currentApp } from "./showcase-env.ts";

/** Sends one event; `leaving`: the page is going away, so a request might not outlive it. */
export type UsageSender = (event: string, properties: Record<string, unknown>, leaving: boolean) => void;

let sender: UsageSender | null = null;

function track(event: string, properties: Record<string, unknown> = {}, leaving = false): void {
  sender?.(event, { app: currentApp(), ...properties }, leaving);
}

/** The interactions connected now, the latest last: a goal reached meanwhile belongs to the latest. */
const live: string[] = [];

/** The visitor opened the app of this page. */
export const trackAppOpened = (): void => track("showcase_app_opened");

/**
 * The visitor followed the bar's link to the code on GitHub: from an app (`app` names it) to its
 * folder, or from the launcher (`app` empty) to the whole repository.
 */
export const trackGitHubOpened = (): void => track("showcase_github_opened");

/** The visitor looked at a DebugPanel tab: opening the panel on it, picking it, or following a link to it. */
export const trackDebugTab = (tab: string): void => track("showcase_debug_tab_opened", { tab });

/**
 * The visitor reached what the app is for (a claim filed, an order paid), named by `goal`.
 * Call it on the change to that state, once for each time the visitor gets there. It belongs
 * to the interaction connected then, if any.
 */
export const trackGoal = (goal: string): void => track("showcase_goal_reached", { goal, interaction_id: live.at(-1) });

/**
 * The visitor took a step on the way to the goal, named by `step` (a fault fixed), with what
 * says how far they got (`{ done: 2, total: 4 }`): where visitors stop short of the goal. It
 * belongs to the interaction connected then, if any, like a goal.
 */
export const trackProgress = (step: string, properties: Record<string, string | number> = {}): void =>
  track("showcase_progress", { ...properties, step, interaction_id: live.at(-1) });

/**
 * Reports a conversation's interactions: each as it starts (a `start()` that connects, not
 * a reconnection after it) and ends, with how long it ran, and its tool calls as Omnio makes
 * them, with who runs each (`function`: the browser, `webhook`, `mcp`, `backend`), and those that fail,
 * without the error, which may quote what the visitor said. Every event carries the
 * `interaction_id`.
 *
 * An interaction runs from its start to its end. A lost connection ends it with the cause
 * `connection_lost`; one that is then resumed ends again later, with the longer duration.
 */
export function useConversationTracking(omnio: Pick<UseConversationReturn, "conversation">): void {
  const { conversation } = omnio;
  useEffect(() => {
    let current: { id: string; startedAt: number } | null = null;
    /** The tools of the calls under way, by call id: a `tool_result` names only the call. */
    const calls = new Map<string, string>();
    const onReady = (ready: { interaction_id: string }, { connection }: { connection: number }) => {
      const id = ready.interaction_id;
      if (connection === 1 || current?.id !== id) {
        current = { id, startedAt: Date.now() };
        track("showcase_interaction_started", { interaction_id: id });
      }
      if (!live.includes(id)) live.push(id);
    };
    const onMessage = ({ dir, message }: ConversationLogEntry) => {
      // Every call starts with a `tool_start`, whoever runs the tool; one the browser runs then comes as a `tool_call` too.
      if (!current || dir !== "in") return;
      if (message.type === "tool_start") {
        calls.set(message.call_id, message.name);
        track("showcase_tool_called", { interaction_id: current.id, tool: message.name, run_by: toolRunBy(conversation, message.name) });
      } else if (message.type === "tool_result" && "status" in message) {
        const tool = calls.get(message.call_id);
        calls.delete(message.call_id);
        // Only a failure: a cancelled call is one the conversation moved on from.
        if (message.status === "error" && tool) {
          track("showcase_tool_failed", { interaction_id: current.id, tool, run_by: toolRunBy(conversation, tool) });
        }
      }
    };
    const onEnded = (end: ConversationEndInfo) => {
      if (!current) return;
      const { id, startedAt } = current;
      if (live.includes(id)) live.splice(live.indexOf(id), 1);
      track(
        "showcase_interaction_ended",
        { interaction_id: id, duration_s: Math.round((Date.now() - startedAt) / 100) / 10, cause: end.cause, reason: end.reason },
        // Closing the tab or leaving the page ends it with the cause `closed`.
        end.cause === "closed",
      );
    };
    conversation.on("ready", onReady).on("message", onMessage).on("ended", onEnded);
    return () => {
      conversation.off("ready", onReady).off("message", onMessage).off("ended", onEnded);
    };
  }, [conversation]);
}
