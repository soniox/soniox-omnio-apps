// Types shared by the showcase's server and browser code: the Interactions API's
// (from the Soniox SDK) and the showcase's own endpoints (/api/_showcase/*).

import type {
  CreateInteractionPayload,
  InteractionAppState,
  InteractionClientGrant,
  InteractionFunctionTool,
  InteractionMcpServer,
  InteractionRecognitionContext,
  InteractionTool,
  InteractionTranscriptItem,
  InteractionWebhookTool,
  SonioxInteractionData,
} from "@soniox/node";

// The Interactions API's own types come from the Soniox SDK, under the names the apps use.
export type FunctionTool = InteractionFunctionTool;
export type WebhookTool = InteractionWebhookTool;
export type McpServer = InteractionMcpServer;
export type Tool = InteractionTool;
/**
 * The words Omnio is told to expect from the user, as an app writes it.
 * The API's own type (`InteractionRecognitionContext`) also allows null sections.
 */
export type RecognitionContext = {
  general?: { key: string; value: string }[];
  text?: string;
  terms?: string[];
};
/** One entry of a stored transcript, discriminated by `type`. */
export type TranscriptEntry = InteractionTranscriptItem;
/** Body of POST /v1/interactions. */
export type InteractionConfig = CreateInteractionPayload;
/** One stored interaction, as GET /v1/interactions/{id} returns it (`config` included). */
export type StoredInteraction = SonioxInteractionData;

/**
 * What the browser needs to join an interaction, as the SDK's `createGrant` returns it
 * (`interaction_id`, `ws_url`, `temp_api_key`, `expires_at`, `initial_state`,
 * `resumed_from`), with the showcase's extras for the DebugPanel and the apps. Safe to
 * hand to the frontend.
 */
export type InteractionGrant = InteractionClientGrant & {
  /** What the interaction runs on, for the DebugPanel: label → value, in display order. */
  details?: Record<string, string>;
  /** The recognition context in use, for the DebugPanel. Null: none. Absent: the backend doesn't know. */
  recognition_context?: InteractionRecognitionContext | null;
  /** Who runs each tool, by tool name (MCP: by `server_label`), for the DebugPanel and `toolRunBy`. Only names, never URLs. */
  tool_kinds?: Record<string, ToolKind>;
};

/** The app's state by name: how each thing is now, or null for a thing that is gone. */
export type AppState = InteractionAppState;

/**
 * `function`: this client runs it. `webhook` / `mcp`: Soniox calls a server. `backend`: the
 * app's backend runs it, as the interaction's client, where the browser joins through the
 * backend (a phone line gateway).
 */
export type ToolKind = "function" | "webhook" | "mcp" | "backend";

/** GET /api/_showcase/options: what the DebugPanel's model, voice and speed pickers offer. */
export type OmnioOptions = {
  models: { id: string; name: string; voices: { id: string; description: string }[] }[];
  /** What runs when nothing is picked (an app may still name its own voice). */
  default_model: string;
  default_voice: string;
  /** The speed when nothing is picked; null: the model's default, which the API doesn't report. */
  default_speed: number | null;
};

/** How a conversation cleans the microphone's audio. */
export type AudioSettings = {
  /** The browser's own processing, asked for when the microphone is opened. */
  echo_cancellation: boolean;
  noise_suppression: boolean;
  auto_gain_control: boolean;
};

/**
 * GET /api/_showcase/audio: this visitor's microphone settings for the next conversation,
 * and what each would be if the visitor left it alone.
 */
export type AudioChoice = { settings: AudioSettings; defaults: AudioSettings };

/** Who did what an event tells: the user, or anything else. */
export type EventSource = "user" | "system";
