// The DebugPanel's view of a conversation. The SDK's timeline holds the items of the
// stored transcript (what the user and Omnio said, events, tool calls and results); the
// panel adds what a debug view wants besides: status lines, errors and warnings, each
// update of the app's state, events still waiting for the server, and who runs each tool.
// Those come from the SDK's events (DebugFeed) and its message log (fromLog), and are
// merged with the timeline by time (debugRows).
import {
  type BrowserConversation,
  type InteractionEventSource,
  type ConversationEndInfo,
  type ConversationLogEntry,
  type ConversationTranscriptItem,
  type ConversationTranscriptToolResult,
} from "@soniox/client";
import type { InteractionGrant, ToolKind } from "../protocol.ts";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Who runs a tool: `unknown` when the grant doesn't say. */
export type RunBy = ToolKind | "unknown";

/** Who runs a tool, from the grant's `tool_kinds`: by name, or an MCP server's `{server_label}_` prefix. */
export function runByOf(kinds: Record<string, ToolKind> | undefined, name: string): RunBy {
  if (!kinds) return "unknown";
  if (Object.prototype.hasOwnProperty.call(kinds, name)) return kinds[name] ?? "unknown";
  return Object.entries(kinds).some(([label, kind]) => kind === "mcp" && name.startsWith(`${label}_`)) ? "mcp" : "unknown";
}

/** The step of the connection that a line tells of. */
export type ConnectionPhase = "connecting" | "interrupted" | "restored" | "reconnecting" | "connected" | "ended";

/** A line the panel adds to the SDK's timeline. */
export type FeedItem = { key: string; at: number } & (
  /** `message`: the server's message it tells of, if one. */
  | { kind: "status"; text: string; message?: string; phase?: ConnectionPhase }
  /**
   * `message`: the server's message it tells of, if one. `detail`: the raw text behind the summary, shown folded. `source`: where it was read, if
   * not from the conversation; `terminal`: the failure ended the conversation.
   */
  | { kind: "error"; text: string; message?: string; detail?: string; source?: string; terminal?: boolean; phase?: ConnectionPhase }
  | { kind: "state"; name: string; content: string | null; initial?: boolean; refused?: string }
  | { kind: "event_sent"; source: InteractionEventSource; content: string; allowInterruptingUser?: boolean }
);

/** One row of the panel's timeline: an item of the SDK's transcript, or a line the panel adds. */
export type DebugRow =
  | FeedItem
  | {
      kind: "item";
      key: string;
      at: number;
      item: ConversationTranscriptItem;
      /** A spoken `user_input` that does not end the user's turn. */
      stillSpeaking?: boolean;
      /** An event sent with `allow_interrupting_user`. */
      allowInterruptingUser?: boolean;
      /** For a `tool_call`: who runs it, and its result once the server sent one. */
      runBy?: RunBy;
      result?: ConversationTranscriptToolResult;
    };

/** An error or warning as the panel lists it: a server `error` message's `error_type` and code first. */
export function problemText(error: Error): string {
  const { errorType, statusCode } = error as { errorType?: unknown; statusCode?: unknown };
  if (typeof errorType !== "string") return error.message;
  return `${errorType}${typeof statusCode === "number" ? ` (${statusCode})` : ""}: ${error.message}`;
}

/** The type of the server's message behind an error or warning, if one: a rejected message's warning starts with it. */
function problemMessage(error: Error): string | undefined {
  const rejected = /^[a-z_]+_rejected\b/.exec(error.message);
  if (rejected) return rejected[0];
  return typeof (error as { errorType?: unknown }).errorType === "string" ? "error" : undefined;
}

/** The server's `reason` when the server ended the conversation; otherwise the cause, in words. */
function endText(end: ConversationEndInfo): string {
  if (end.cause === "server") return end.reason ?? "server";
  return end.cause === "connection_lost" ? "connection lost" : end.cause;
}

/** The `interaction_ended` reasons of an end nobody failed at: the client stopped, or a limit was reached. */
const NORMAL_END_REASONS = new Set(["client_stop", "client_disconnect", "max_duration"]);

/** An end the panel reports as an error: a failure, a lost connection, or a server end for a reason other than a normal one. */
export function isAbnormalEnd(end: ConversationEndInfo): boolean {
  if (end.cause === "server") return !NORMAL_END_REASONS.has(end.reason ?? "");
  return end.cause === "error" || end.cause === "connection_lost";
}

/**
 * Lines a conversation's events give: status (connecting, connected, ended), errors and
 * warnings, and the app state the interaction started with. Starts over with each
 * conversation. One per BrowserConversation (`feedOf`), attached for its lifetime, so a
 * panel that switches between conversations keeps each one's lines.
 */
export class DebugFeed {
  private items: readonly FeedItem[] = [];
  private problems: readonly string[] = [];
  private next = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly interaction: BrowserConversation) {
    interaction.on("status_change", ({ new_status }) => {
      if (new_status === "connecting") {
        this.items = [];
        this.problems = [];
        this.add({ kind: "status", text: "Connecting", phase: "connecting" });
      } else if (new_status === "resuming") {
        this.add({ kind: "status", text: "Reconnecting", phase: "reconnecting" });
      } else if (new_status === "ended") {
        const end = interaction.getSnapshot().end;
        const text = end ? `Ended: ${endText(end)}${end.message ? ` (${end.message})` : ""}` : "Ended";
        const message = end?.reason ? "interaction_ended" : undefined;
        // A failure (`error`) is already listed by its `error` event.
        if (end && isAbnormalEnd(end) && end.cause !== "error") this.problem(text, { message, phase: "ended" });
        else this.add({ kind: "status", text, message, phase: "ended" });
      }
    });
    interaction.on("connection_health_change", ({ old_health, new_health }) => {
      if (new_health === "interrupted") this.add({ kind: "status", text: "Connection interrupted", phase: "interrupted" });
      // The other changes are told by the status, or by the connection that is ready.
      else if (old_health === "interrupted" && new_health === "ok") this.add({ kind: "status", text: "Connection restored", phase: "restored" });
    });
    interaction.on("ready", (ready) => {
      this.add({ kind: "status", text: "Connected", message: "interaction_ready", phase: "connected" });
      const initial = (interaction.grant as InteractionGrant | null)?.initial_state ?? {};
      for (const [name, content] of Object.entries(initial)) this.add({ kind: "state", name, content, initial: true });
    });
    const problem = (error: Error) => this.problem(problemText(error), { message: problemMessage(error) });
    interaction.on("error", problem);
    interaction.on("warning", problem);
  }

  private problem(text: string, extra: { message?: string; detail?: string; source?: string; terminal?: boolean; phase?: ConnectionPhase; at?: number } = {}): void {
    this.problems = [...this.problems, text];
    this.add({ kind: "error", text, ...extra });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The lines so far, oldest first. A new array after every change. */
  readonly getItems = (): readonly FeedItem[] => this.items;

  /** The errors and warnings of the conversation, as text. A new array after every change. */
  readonly getProblems = (): readonly string[] => this.problems;

  private add(item: DistributiveOmit<FeedItem, "key" | "at"> & { at?: number }): void {
    this.items = [...this.items, { at: Date.now(), ...item, key: `f${++this.next}` } as FeedItem];
    for (const listener of this.listeners) listener();
  }
}

const feeds = new WeakMap<BrowserConversation, DebugFeed>();

/** The feed of a conversation, attached at the first call. */
export function feedOf(interaction: BrowserConversation): DebugFeed {
  let feed = feeds.get(interaction);
  if (!feed) {
    feed = new DebugFeed(interaction);
    feeds.set(interaction, feed);
  }
  return feed;
}

/** What the message log gives the panel. */
type FromLog = {
  /** Each `state` the client sent, marked when the server refused it; events not yet recorded. */
  items: FeedItem[];
  /** Whether each `user_input` ends the person's turn, in order. */
  endsTurn: boolean[];
  /** `allow_interrupting_user` of the event behind each `event_recorded`, in order. */
  eventFlags: (boolean | undefined)[];
  /** Calls that came as `tool_call`: this client runs them. */
  functionCalls: Set<string>;
};

/** Read the message log of the conversation (`showcaseOptions` keeps it). */
export function fromLog(log: readonly ConversationLogEntry[]): FromLog {
  const items: FeedItem[] = [];
  const pending: Extract<FeedItem, { kind: "event_sent" }>[] = [];
  const endsTurn: boolean[] = [];
  const eventFlags: (boolean | undefined)[] = [];
  const functionCalls = new Set<string>();
  for (const entry of log) {
    const message = entry.message as { type: string; [key: string]: unknown };
    const key = `l${entry.seq}`;
    if (entry.dir === "out" && message.type === "state") {
      items.push({ kind: "state", key, at: entry.at, name: String(message.name), content: (message.content as string | null) ?? null });
    } else if (entry.dir === "in" && message.type === "state_rejected") {
      const index = items.findLastIndex((item) => item.kind === "state" && item.name === message.name);
      if (index >= 0) items[index] = { ...(items[index] as Extract<FeedItem, { kind: "state" }>), refused: String(message.reason) };
    } else if (entry.dir === "out" && message.type === "event") {
      const sent: Extract<FeedItem, { kind: "event_sent" }> = {
        kind: "event_sent",
        key,
        at: entry.at,
        source: message.source as InteractionEventSource,
        content: String(message.content),
        ...(typeof message.allow_interrupting_user === "boolean" && { allowInterruptingUser: message.allow_interrupting_user }),
      };
      pending.push(sent);
    } else if (entry.dir === "in" && message.type === "event_recorded") {
      const index = pending.findIndex((e) => e.source === message.source && e.content === message.content);
      eventFlags.push(index >= 0 ? pending[index]!.allowInterruptingUser : undefined);
      if (index >= 0) pending.splice(index, 1);
    } else if (entry.dir === "in" && message.type === "user_input") {
      endsTurn.push(true);
    } else if (entry.dir === "in" && message.type === "tool_call") {
      functionCalls.add(String(message.call_id));
    }
  }
  return { items: [...items, ...pending], endsTurn, eventFlags, functionCalls };
}

/**
 * The panel's timeline: the SDK's items with what the log adds to them, and the
 * feed's and the log's lines, by time (a line before an item of the same millisecond).
 * A tool's result is shown with its call.
 */
export function debugRows(
  timeline: readonly ConversationTranscriptItem[],
  feed: readonly FeedItem[],
  log: readonly ConversationLogEntry[],
  grant: InteractionGrant | null,
): DebugRow[] {
  const read = fromLog(log);
  // The log may have dropped its oldest messages: line its flags up with the timeline from the end.
  const align = <T>(flags: T[], count: number) => (i: number): T | undefined => flags[flags.length - count + i];
  const users = timeline.filter((item) => item.type === "user_input");
  const events = timeline.filter((item) => item.type === "event");
  const endsTurn = align(read.endsTurn, users.length);
  const eventFlag = align(read.eventFlags, events.length);
  const calls = new Set(timeline.flatMap((item) => (item.type === "tool_call" ? [item.call_id] : [])));
  const results = new Map(timeline.flatMap((item) => (item.type === "tool_result" ? [[item.call_id, item] as const] : [])));

  const rows: DebugRow[] = [];
  for (const item of timeline) {
    const row: DebugRow = { kind: "item", key: `t${item.id}`, at: item.at, item };
    if (item.type === "user_input" && !item.typed && endsTurn(users.indexOf(item)) === false) row.stillSpeaking = true;
    if (item.type === "event") {
      const allow = eventFlag(events.indexOf(item));
      if (allow !== undefined) row.allowInterruptingUser = allow;
    }
    if (item.type === "tool_call") {
      row.runBy = read.functionCalls.has(item.call_id) ? "function" : runByOf(grant?.tool_kinds, item.name);
      const result = results.get(item.call_id);
      if (result) row.result = result;
    }
    // Shown with its call.
    if (item.type === "tool_result" && calls.has(item.call_id)) continue;
    rows.push(row);
  }
  const lines = [...feed, ...read.items].sort((a, b) => a.at - b.at);
  // Merge by time; a line goes before an item of the same millisecond.
  const merged: DebugRow[] = [];
  let i = 0;
  for (const row of rows) {
    while (i < lines.length && lines[i]!.at <= row.at) merged.push(lines[i++]!);
    merged.push(row);
  }
  while (i < lines.length) merged.push(lines[i++]!);
  return merged;
}
