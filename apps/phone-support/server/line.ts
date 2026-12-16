// The phone line: a stand-in for the SIP leg and the telephony provider.
//
//   handset (browser)  ──16-bit PCM, 8 kHz──►  gateway (here)  ──G.711 μ-law, 8 kHz──►  Omnio
//                      ◄──16-bit PCM, 8 kHz──                  ◄──G.711 μ-law, 8 kHz──
//
// The browser's softphone is the caller's handset. It joins with the Soniox
// SDK (@soniox/react), as if this were a Soniox WebSocket, using a single-use
// token instead of a key. The gateway opens the real interaction itself,
// through shared/server, in the phone line's own format (μ-law at 8 kHz both
// ways, as a SIP trunk delivers it), joins it with the Node SDK's
// connectConversation, and converts at the handset's edge.
//
// Every call with a visitor is one conversation: the first call creates the
// interaction (POST /v1/interactions), and each later call resumes the latest
// one (POST /v1/interactions/{id}/resume), so the agent hears everything said
// before. A resumed interaction keeps its instructions, tools, voice and audio
// format; only the opening (and the duration, timezone, events) can change
// per call. The handset's player confirms what has played, as a
// provider's playback acknowledgments would: a ReportedAudioSink takes those
// reports and tells Omnio. Tools run here, in the controller, never
// on the handset: a phone has no screen.
//
// To attach a real SIP or PSTN provider instead, replace the handset side of
// this file (the browser socket) with the provider's media stream; the Omnio
// side and the tools stay as they are.
import { randomBytes } from "node:crypto";
import websocket from "@fastify/websocket";
import { connectConversation, type Conversation, type InteractionEventSource, ReportedAudioSink } from "@soniox/node";
import type { FastifyInstance } from "fastify";
import WebSocket, { type RawData } from "ws";
import {
  createInteraction,
  type InteractionGrant,
  resumeInteraction,
  SonioxApiError,
  type Tool,
} from "../../../shared/server/index.ts";
import { mulawToPcm, pcmToMulaw } from "./mulaw.ts";
import type { SupportService } from "./service.ts";
import { type CallContext, toolHandlers } from "./tools.ts";

export interface CallSetup {
  context: CallContext;
  /** Used when the conversation starts; a resumed call keeps the first call's. */
  instructions: string;
  tools: Tool[];
  opening: { mode: "agent"; text: string } | { mode: "user" };
  /** The conversation's latest interaction, to resume; null for the first call. */
  resumeFrom: string | null;
  /** The call connected as this interaction: the next call resumes it. */
  onConnected: (interactionId: string) => void;
}

const RATE = 8000 as const;
const TOKEN_TTL_MS = 60_000;

const pending = new Map<string, { setup: CallSetup; expires: ReturnType<typeof setTimeout> }>();

/** A single-use token the handset presents to join this call. */
export function issueCall(setup: CallSetup) {
  const token = randomBytes(24).toString("base64url");
  pending.set(token, { setup, expires: setTimeout(() => pending.delete(token), TOKEN_TTL_MS).unref() });

  return token;
}

/** Alex's voice, unless SONIOX_VOICE or the DebugPanel picks another. */
const VOICE = process.env.SONIOX_VOICE ?? "Reid";

/** Resume the conversation, or start it: the interaction for this call. */
async function openInteraction(setup: CallSetup): Promise<InteractionGrant> {
  const perCall = {
    opening: setup.opening,
    timezone: "America/Los_Angeles",
    user_events_enabled: true,
    client_reference_id: setup.context.visitor,
    max_duration_ms: 15 * 60 * 1000,
  };
  if (setup.resumeFrom) {
    try {
      return await resumeInteraction(setup.resumeFrom, perCall);
    } catch (e) {
      // Too old, or gone: start a new conversation rather than fail the call.
      console.warn(`[phone-support] could not resume ${setup.resumeFrom}, starting over: ${(e as Error).message}`);
    }
  }
  const config = {
    ...perCall,
    instructions: setup.instructions,
    tools: setup.tools,
    // The phone line's own format, both ways.
    input_audio_format: "mulaw" as const,
    input_sample_rate: RATE,
    output_audio_format: "mulaw" as const,
    output_sample_rate: RATE,
  };
  try {
    return await createInteraction({ ...config, voice: VOICE });
  } catch (e) {
    if (!(e instanceof SonioxApiError && e.errorType === "voice_not_found")) {
      throw e;
    }
    // Alex speaks with the default voice then.
    console.warn(`[phone-support] no voice "${VOICE}" here, using the default voice`);
    return createInteraction(config);
  }
}

/**
 * Add the phone line, `GET /line` (WebSocket), to the app. `open` gets the
 * call's interaction (tests pass a fake one).
 */
export async function registerLine(app: FastifyInstance, service: SupportService, open = openInteraction) {
  if (!app.hasDecorator("websocketServer")) {
    await app.register(websocket, { options: { maxPayload: 1 << 20 } });
  }

  app.get("/line", { websocket: true }, (handset, req) => {
    /** The handset was told the call is over (`interaction_ended` or `error`): nothing more goes to it. */
    let told = false;
    const send = (msg: Record<string, unknown>) => {
      if (told || handset.readyState !== WebSocket.OPEN) {
        return;
      }
      told = msg.type === "interaction_ended" || msg.type === "error";
      handset.send(JSON.stringify(msg));
    };
    const refuse = (errorType: string, message: string, code: number) => {
      send({ type: "error", error_code: code, error_type: errorType, error_message: message });
      handset.close(1000);
    };

    // The handset authenticates like a browser on the Soniox socket: the token rides in the protocols list.
    const [, token = ""] = String(req.headers["sec-websocket-protocol"] ?? "")
      .split(",")
      .map((p) => p.trim());
    const call = pending.get(token);
    if (!call) {
      return refuse("unauthenticated", "This call's token is invalid, used or expired. Dial again.", 401);
    }
    pending.delete(token);
    clearTimeout(call.expires);
    const { setup } = call;

    /** Omnio is ready: the audio can flow. Later failures are told as drops. */
    let ready = false;
    /** The conversation, once `connectConversation` resolves. */
    let omnio: Conversation | null = null;
    /** The caller hung up (the handset's socket closed). */
    let hungUp = false;
    /** Stops a connection that is not ready yet, when the caller hangs up. */
    const connecting = new AbortController();

    // Omnio's speech plays on the handset, whose player reports how far it got
    // (`position` messages). The sink passes those reports to Omnio. On a cancel
    // the handset clears its own player on the `agent_output_cancel` it is
    // sent, and its final `position` settles the cancel. The audio itself goes
    // to the handset with its message (`agent_output_audio` below), timestamps and all.
    const playback = new ReportedAudioSink();

    const finish = () => {
      handset.close(1000);
      connecting.abort();
      omnio?.close();
    };

    const connect = async () => {
      let grant: InteractionGrant;
      try {
        grant = await open(setup);
      } catch (e) {
        const code = e instanceof SonioxApiError ? e.status : 502;
        const errorType = e instanceof SonioxApiError ? e.errorType : "service_unavailable";
        return refuse(errorType, `Omnio refused the call: ${(e as Error).message}`, code);
      }
      if (hungUp) {
        return;
      }
      try {
        // Join the grant like any client of a created interaction: its temporary key needs no API key.
        omnio = await connectConversation(
          grant,
          {
            playback,
            tool_handlers: toolHandlers(service, setup.context),
            signal: connecting.signal,
            on: {
              // Omnio → handset: every server message but `tool_call` (the tools run
              // here), the ready message rewritten for the handset's 8 kHz PCM, and
              // μ-law audio as 16-bit PCM.
              message: ({ dir, message }) => {
                if (dir !== "in") {
                  return;
                }
                switch (message.type) {
                  case "interaction_ready": // sent by the ready handler, below
                  case "agent_output_audio": // sent with its audio by the agent_output_audio handler
                  case "tool_call":
                    return;
                  }
                send(message as unknown as Record<string, unknown>);
              },
              ready: (message) => {
                ready = true;
                setup.onConnected(message.interaction_id);
                send({
                  ...message,
                  input_format: "pcm_s16le",
                  input_sample_rate: RATE,
                  input_num_channels: 1,
                  output_sample_rate: RATE,
                  output_format: "pcm_s16le",
                  // For the DebugPanel: the handset's grant is the gateway's, so the interaction's details (a resume among them) come here.
                  details: grant.details,
                });
              },
              agent_output_audio: (audio, message) => {
                if (ready) {
                  const line = mulawToPcm(Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength));
                  send({ ...message, audio: line.toString("base64") });
                }
              },
              ended: (end) => {
                // A failure: the error handler, or the catch below, tells the handset.
                if (end.cause === "error") {
                  return;
                }
                // The server's own `interaction_ended` went through above; a dropped connection has none.
                if (end.cause === "connection_lost") {
                  send({ type: "interaction_ended", reason: "server_error", message: "The line dropped." });
                }
                finish();
              },
              warning: (error) => {
                console.warn(`[phone-support] ${error.message}`);
              },
              error: (error) => {
                if (!ready) {
                  return; // failed to connect: the catch below tells the handset
                }
                // A server `error` message went through above; this covers the rest.
                refuse("service_unavailable", `Omnio dropped the call: ${error.message}`, 502);
                finish();
              },
            },
          },
        );
      } catch (e) {
        if (!hungUp) {
          refuse("service_unavailable", `Could not reach Omnio: ${(e as Error).message}`, 502);
        }
        finish();
        return;
      }
      if (hungUp) {
        // The caller hung up meanwhile.
        void omnio.stop({ timeout_ms: 2000 });
      }
    };
    void connect();

    // Handset → Omnio: PCM becomes μ-law; playback reports go to the sink; events and hang-ups pass through.
    handset.on("message", (data: RawData, isBinary: boolean) => {
      const bytes = Buffer.isBuffer(data) ? data : Buffer.concat(data as Buffer[]);
      if (isBinary) {
        if (bytes.length > 0 && ready) {
          omnio?.sendAudio(pcmToMulaw(bytes));
        }

        return;
      }
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(bytes.toString("utf8"));
      } catch {
        return;
      }
      switch (msg.type) {
        case "position": {
          const index = Number(msg.output_index);
          const played = Number(msg.played_s);
          if (Number.isFinite(index) && Number.isFinite(played)) {
            // `done`: played to the end, or, after an `agent_output_cancel`, the final position.
            if (msg.done === true) {
              playback.finished(index, played);
            } else {
              playback.progress(index, played);
            }
          }
          return;
        }
        case "event":
          if (typeof msg.content === "string" && (msg.source === "user" || msg.source === "system")) {
            const allow = typeof msg.allow_interrupting_user === "boolean" ? msg.allow_interrupting_user : undefined;
            void omnio?.sendEvent(msg.source as InteractionEventSource, msg.content, { allow_interrupting_user: allow });
          }
          return;
        case "stop":
          if (omnio) void omnio.stop();
          else finish();
          return;
        default:
          // `user_text` and the rest: this is a voice-only line.
          return;
      }
    });
    handset.on("close", () => {
      hungUp = true;
      if (!omnio) {
        connecting.abort();
        return;
      }
      // The caller hung up: end the interaction cleanly, or drop it after 2 s. The handset
      // will report no more, so the positions it last reported are the final ones.
      playback.settleAll();
      void omnio.stop({ timeout_ms: 2000 });
    });
  });
}
