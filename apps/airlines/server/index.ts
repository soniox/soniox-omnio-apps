// Airlines backend, mounted at /api/airlines. Each visitor's cookie is their
// sandbox (req.visitorId). Routes:
//   GET  /state, POST /reset                       the visitor's sandbox
//   POST /interactions {kind}                      a session with an agent: resumes the visitor's conversation with it if there is one
//   POST /conversation/connected, /conversation/forget   the conversation to resume
//   POST /actions/:name                            the named domain actions only (tools/)
//   POST /controls/disrupt, /call/decline          demo controls (never model-callable)
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { createInteraction, type InteractionGrant, isStillEnding, openAppDb, resumeInteraction } from "../../../shared/server/index.ts";
import { recognitionContext } from "./recognition.ts";
import { sessionInput, sessionStart } from "./session.ts";
import { type Agent, AGENTS } from "./agents/index.ts";
import { ACTIONS } from "./tools/index.ts";
import { AirlineService, DomainError, supportKey } from "./service.ts";

const service = new AirlineService(openAppDb(join(import.meta.dirname, ".."), "SELECT 1"));

// Two agents, each with its own instructions and tools (agents/): the assistant
// (Skye) in the side panel, and the support agent (Alex) for calls in both
// directions and for chat. A resumed session keeps its first session's
// instructions and tools.
const { assistant: ASSISTANT, "support-agent": SUPPORT_AGENT } = AGENTS;

const SESSION_MAX_MS = 10 * 60_000;

/**
 * The agents' voice: Harper, "a relaxed female voice with natural pauses and a
 * casual, unscripted delivery". A resumed conversation keeps
 * the voice it started with; a change of voice starts a new conversation
 * (SETUP). The Debug panel's voice picker still wins, for trying others.
 */
const VOICE = process.env.AIRLINES_VOICE ?? "Harper";

/** Fingerprint of what an agent's resumed conversation keeps; a change starts new conversations. */
const setupOf = (agent: Agent) => `${createHash("sha1").update(agent.instructions).update(JSON.stringify(agent.tools)).update(VOICE).digest("hex").slice(0, 12)}:${agent.id}`;
const SETUP = { assistant: setupOf(ASSISTANT), "support-agent": setupOf(SUPPORT_AGENT) };

// ── Guards ───────────────────────────────────────────────────────────────────

/** Browser writes must come from this site. */
function sameOrigin(req: FastifyRequest) {
  const origin = req.headers.origin;
  if (!origin) {
    return true;
  }
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const buckets = new Map<string, number[]>();

/** At most `limit` hits per `windowMs` for this key. */
function allow(key: string, limit: number, windowMs: number, count = true) {
  const now = Date.now();
  const recent = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (count) {
    recent.push(now);
  }
  buckets.set(key, recent);

  return recent.length <= limit;
}

function fail(reply: FastifyReply, sandbox: string | null, status: number, code: string, message: string, retryable = false) {
  return reply.status(status).send({
    ok: false,
    requestId: randomUUID(),
    revision: sandbox ? service.state(sandbox).revision : 0,
    error: { code, message, retryable },
  });
}

function errorReply(reply: FastifyReply, sandbox: string, e: unknown) {
  if (e instanceof DomainError) {
    return fail(reply, sandbox, e.status, e.code, e.message, e.retryable);
  }
  if (e instanceof z.ZodError) {
    const detail = e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");

    return fail(reply, sandbox, 400, "invalid_arguments", `Invalid arguments. ${detail}`);
  }
  throw e;
}

// ── Sessions ─────────────────────────────────────────────────────────────────

/** An IANA zone the runtime knows ("Europe/Ljubljana"), or nothing. */
function validZone(zone: string | undefined): string | null {
  if (!zone || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(zone)) {
    return null;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });

    return zone;
  } catch {
    return null;
  }
}

// ── Routes ───────────────────────────────────────────────────────────────────

const plugin: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", async (req, reply) => {
    if (req.method !== "GET" && !sameOrigin(req)) {
      return fail(reply, null, 403, "bad_origin", "Writes must come from this site.");
    }
    // Dates (today, the booking window) follow the traveler's calendar, as Omnio's sense of time does.
    const zone = validZone(String(req.headers["x-timezone"] ?? ""));
    if (zone) {
      service.setTimezone(req.visitorId, zone);
    }
  });

  app.get("/state", async (req) => service.state(req.visitorId));

  app.post("/reset", async (req) => {
    service.reset(req.visitorId);

    return service.state(req.visitorId);
  });

  app.post<{ Body: unknown }>("/interactions", async (req, reply) => {
    const sandbox = req.visitorId;
    try {
      const input = sessionInput.parse(req.body ?? {});
      if (!allow(`session:${sandbox}`, 12, 10 * 60_000)) {
        return fail(reply, sandbox, 429, "rate_limited", "Too many sessions in a few minutes. Wait a little and try again.", true);
      }
      const support = input.kind !== "assistant";
      const key = support ? supportKey(sandbox) : sandbox;
      const agent = support ? SUPPORT_AGENT : ASSISTANT;
      // Each conversation remembers the setup (agent, instructions, tools, voice) it started with.
      const setup = SETUP[agent.id];
      const convo = service.conversation(key);
      const resumable = Boolean(convo.interactionId && convo.setup === setup);
      const start = sessionStart(service, sandbox, input);
      const timezone = validZone(input.timezone);
      const perSession = {
        ...(timezone ? { timezone } : {}),
        max_duration_ms: SESSION_MAX_MS,
        user_events_enabled: true,
        system_events_enabled: true,
        typing_enabled: true,
        client_reference_id: sandbox,
      };

      let grant: InteractionGrant | null = null;
      let resumed = false;
      // A conversation started with other instructions, tools or voice would keep them: start afresh instead.
      let freshBecause: "setup_changed" | "resume_failed" | null = convo.interactionId && !resumable ? "setup_changed" : null;
      if (resumable) {
        const config = { ...perSession, ...start(true) };
        try {
          grant = await resumeInteraction(convo.interactionId!, config);
          resumed = true;
        } catch (e) {
          // The page tries again, rather than lose the conversation.
          if (input.dropped && isStillEnding(e)) {
            throw e;
          }
          // Too old, gone, or not resumable: start a new conversation. Bookings don't depend on it.
          req.log.warn(`[airlines] could not resume ${convo.interactionId}: ${(e as Error).message}`);
          freshBecause = "resume_failed";
        }
      }
      grant ??= await createInteraction({
        ...perSession,
        ...start(false),
        voice: VOICE,
        instructions: agent.instructions,
        tools: agent.tools,
        recognition_context: recognitionContext(agent.id),
      });
      service.issued(key, grant.interaction_id, resumed ? null : setup);

      return { ...grant, resumed, fresh_because: freshBecause, channel: support ? "support" : "assistant" };
    } catch (e) {
      return errorReply(reply, sandbox, e);
    }
  });

  app.post<{ Body: { interaction_id?: unknown; channel?: unknown } }>("/conversation/connected", async (req) => ({
    ok: service.connected(req.body?.channel === "support" ? supportKey(req.visitorId) : req.visitorId, String(req.body?.interaction_id ?? "")),
  }));

  app.post("/conversation/forget", async (req) => {
    service.forgetConversation(req.visitorId);

    return service.state(req.visitorId);
  });

  app.post<{ Params: { name: string }; Body: unknown }>("/actions/:name", async (req, reply) => {
    const sandbox = req.visitorId;
    const action = Object.hasOwn(ACTIONS, req.params.name) ? ACTIONS[req.params.name] : undefined;
    if (!action) {
      return fail(reply, sandbox, 404, "unknown_action", `There is no action ${req.params.name}.`);
    }
    if (!allow(`action:${sandbox}`, 90, 60_000)) {
      return fail(reply, sandbox, 429, "rate_limited", "Too many requests in a minute. Slow down a little.", true);
    }
    // Guessing booking codes: a few wrong lookups are fine, a stream of them isn't.
    const lookup = req.params.name === "find_booking";
    if (lookup && !allow(`lookup:${sandbox}`, 10, 10 * 60_000, false)) {
      return fail(reply, sandbox, 429, "too_many_lookups", "Too many booking lookups that didn't match. Please wait a few minutes.", true);
    }
    try {
      // The page marks the traveler's own taps; tool calls from the assistant come without it.
      const tap = req.headers["x-airlines-tap"] === "1";
      const result = action.run(service, sandbox, action.input.parse(req.body ?? {}), { tap });

      return { ok: true, requestId: randomUUID(), revision: service.state(sandbox).revision, result, state: service.state(sandbox) };
    } catch (e) {
      if (lookup && e instanceof DomainError && e.code === "booking_not_found") {
        allow(`lookup:${sandbox}`, 10, 10 * 60_000);
      }

      return errorReply(reply, sandbox, e);
    }
  });

  // Demo controls: the visitor's own sandbox only, never model-callable.
  app.post<{ Body: { code?: unknown } }>("/controls/disrupt", async (req, reply) => {
    try {
      const r = service.disrupt(req.visitorId, typeof req.body?.code === "string" ? req.body.code : undefined);

      return { ok: true, booking: r.booking, state: service.state(req.visitorId) };
    } catch (e) {
      return errorReply(reply, req.visitorId, e);
    }
  });

  app.post("/call/decline", async (req) => {
    service.declineCall(req.visitorId);

    return service.state(req.visitorId);
  });
};

export default plugin;
