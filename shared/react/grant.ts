// The browser's side of a grant: fetch it from the app's backend, read the
// showcase's extras back from the SDK, and open the microphone with the
// visitor's DebugPanel settings.
import type { BrowserConversation, BrowserConversationGrantContext, BrowserConversationMicrophone, BrowserConversationSnapshot } from "@soniox/client";
import type { UseConversationReturn } from "@soniox/react";
import type { AudioChoice, AudioSettings, InteractionGrant } from "../protocol.ts";
import { runByOf, type RunBy } from "./debug-feed.ts";
import { showcaseDebug } from "./showcase-env.ts";

/**
 * POST to the app's endpoint that creates (or resumes) the interaction, and return
 * the grant it answers. For `getGrant` of `useConversation`:
 * `getGrant: () => fetchGrant("/api/<app>/interactions")`. Throws the backend's message.
 */
export async function fetchGrant(url: string, body: unknown = {}): Promise<InteractionGrant> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ?? `Request failed (${res.status})`);
  return data as InteractionGrant;
}

/**
 * What `getGrant` sends the backend after a dropped connection, for its `resumeDropped`: the
 * interaction to resume, and the app's state as it is now. Empty at a start. For an app that
 * sets `resumeOnConnectionLost`: `getGrant: (context) => fetchGrant(url, resumeFields(context))`.
 */
export function resumeFields({ resume_interaction_id, initial_state }: Pick<BrowserConversationGrantContext, "resume_interaction_id" | "initial_state">) {
  return resume_interaction_id ? { resume_interaction_id, initial_state } : {};
}

/**
 * The grant of the latest connection with the showcase's extras (`details`,
 * `recognition_context`, `tool_kinds`): the SDK keeps the
 * grant as `getGrant` returned it. Null before the first.
 */
export function showcaseGrant(snapshot: Pick<BrowserConversationSnapshot<InteractionGrant>, "grant">): InteractionGrant | null {
  return snapshot.grant;
}

/**
 * Who runs a tool of the conversation, from the grant's `tool_kinds`: `function` (the
 * browser), `webhook` (the app's backend), `mcp`, or `unknown`. For example in
 * `onToolResult: (call) => toolRunBy(omnio, call.name) === "webhook" && reload()`.
 */
export function toolRunBy(target: Pick<UseConversationReturn<InteractionGrant>, "getState"> | BrowserConversation, name: string): RunBy {
  const grant = ("getState" in target ? target.getState().grant : target.grant) as InteractionGrant | null;
  return runByOf(grant?.tool_kinds, name);
}

// ── The microphone ───────────────────────────────────────────────────────────

/** The browser processing asked for when the backend's audio settings can't be read: none of it. */
const FALLBACK_AUDIO: AudioSettings = {
  echo_cancellation: false,
  noise_suppression: false,
  auto_gain_control: false,
};

/**
 * The `microphone` option of `useConversation`: asks the browser for the echo
 * cancellation, noise suppression and auto gain this visitor picked in the
 * DebugPanel's Settings tab (GET /api/_showcase/audio), all off if they can't be read.
 * Chrome's `voiceIsolation` constraint is always asked off.
 */
export const showcaseMicrophone: Exclude<BrowserConversationMicrophone, boolean> = async () => {
  let settings = FALLBACK_AUDIO;
  try {
    const res = await fetch("/api/_showcase/audio", { signal: AbortSignal.timeout(5_000) });
    if (res.ok) settings = ((await res.json()) as AudioChoice).settings;
  } catch {
    // The defaults above.
  }
  return {
    echoCancellation: settings.echo_cancellation,
    noiseSuppression: settings.noise_suppression,
    autoGainControl: settings.auto_gain_control,
    // Not in TypeScript's MediaTrackConstraints yet; browsers without it ignore it.
    ...({ voiceIsolation: false } as MediaTrackConstraints),
  };
};

/**
 * What every app passes to `useConversation` for the DebugPanel:
 * `useConversation<InteractionGrant>({ ...showcaseOptions, getGrant, toolHandlers: tools })`. The visitor's
 * microphone settings, and the message log for the Raw messages tab, kept only
 * where the DebugPanel shows (local and dev, `showcaseDebug()`): read when spread.
 * The log keeps `agent_output_audio` too, without the audio, so that an export
 * shows when each chunk of Omnio's speech arrived; there are a few a second
 * while Omnio speaks, hence the larger limit.
 */
export const showcaseOptions = {
  microphone: showcaseMicrophone,
  get log(): false | { audio: true; limit: number } {
    return showcaseDebug() && { audio: true, limit: LOG_LIMIT };
  },
};

/** Entries the message log keeps: about an hour of conversation with Omnio's audio chunks. */
const LOG_LIMIT = 20000;
