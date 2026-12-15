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
import { addDays, daysBetween } from "./schedule.ts";
import { recognitionContext } from "./recognition.ts";
import { city, flightLine, longDate, say12 } from "../shared/format.ts";
import type { Booking } from "../shared/types.ts";
import { type Agent, AGENTS } from "./agents/index.ts";
import { ACTIONS } from "./tools/index.ts";
import { AirlineService, DomainError, supportKey } from "./service.ts";

const service = new AirlineService(openAppDb(join(import.meta.dirname, ".."), "SELECT 1"));

// Two agents, each with its own instructions and tools (agents/): the assistant
// (Skye) in the side panel, and the support agent (Alex) for calls in both
// directions and for chat. A resumed session keeps its first session's
// instructions and tools.
const { assistant: ASSISTANT, "support-agent": SUPPORT_AGENT } = AGENTS;

const OPENING_FIRST = `Hi, I'm ${ASSISTANT.persona} from Soniox Air. Where would you like to fly? I can also help with a booking you already have.`;
const OPENING_AGAIN = `Welcome back, it's ${ASSISTANT.persona} from Soniox Air. How can I help?`;
const ALEX = SUPPORT_AGENT.persona;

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

/** How a person says when a flight is: "tomorrow morning", "on Friday evening", "on Friday, December 4th, in the afternoon". */
function whenSaid(sandbox: string, f: { date: string; depart: string }) {
  const hour = Number(f.depart.slice(0, 2));
  const part = hour < 5 ? "night" : hour < 12 ? "morning" : hour < 17 ? "afternoon" : hour < 21 ? "evening" : "night";
  const days = daysBetween(service.today(sandbox), f.date);
  if (days === 0) {
    return part === "night" ? "tonight" : `this ${part}`;
  }
  if (days === 1) {
    return `tomorrow ${part}`;
  }
  const weekday = longDate(f.date).split(",")[0];

  return days < 7 ? `on ${weekday} ${part}` : `on ${longDate(f.date)}, in the ${part}`;
}

/** The cancelled flight a support session is about: the booking (its details are in the page's `booking` state) and the flight. */
function cancelled(booking: Booking, segment: Booking["segments"][number]) {
  return {
    booking_code: booking.code,
    last_name: booking.lastName,
    cancelled_flight: { segment_id: segment.segmentId, flight: say12(flightLine(segment.flight)), reason: segment.disruption ?? "operational reasons" },
  };
}

/** What the support agent says first when the airline calls about a cancelled flight. */
function outboundOpening(sandbox: string) {
  const { call, booking, segment } = service.answerCall(sandbox);
  const first = call.to.split(" ")[0];
  const f = segment.flight;

  return {
    opening: `Hi ${first}, it's ${ALEX} from Soniox Air. I'm calling about your flight to ${city(f.to)} ${whenSaid(sandbox, f)}. I'm afraid it's been cancelled, because of ${segment.disruption ?? "an operational problem"}. I'm really sorry. I can get you on another flight right away, at no cost. Is now a good time?`,
    context: {
      why: "You called the traveler about this cancellation, and they answered. Your opening line told them. Help them rebook.",
      ...cancelled(booking, segment),
    },
  };
}

/**
 * The traveler calls in after the airline's call about a cancellation: they
 * missed it, declined it, or it dropped; or they open a support chat about it.
 * Like a real call center, the agent knows who it is and why, and continues
 * from there instead of starting over.
 */
function callbackOpening(sandbox: string, resuming: boolean, chat: boolean) {
  const call = service.call(sandbox);
  if (!call || (call.status !== "missed" && call.status !== "answered")) {
    return null;
  }
  const booking = service.booking(sandbox, call.code);
  const segment = booking.segments.find((s) => s.segmentId === call.segmentId);
  if (booking.status !== "disrupted" || !segment || segment.status !== "cancelled") {
    return null;
  }
  const first = call.to.split(" ")[0];
  const f = segment.flight;
  // A call that was answered and dropped is in the conversation the agent resumes; a missed one never happened for it.
  const dropped = call.status === "answered" && resuming;

  return {
    opening: dropped
      ? `Hi ${first}, it's ${ALEX} again. Let's pick up where we left off with your flight to ${city(f.to)}. Shall we find you a new one?`
      : `Hi ${first}, it's ${ALEX} at Soniox Air, thanks for ${chat ? "getting in touch" : "calling back"}. I tried to reach you earlier: I'm afraid your flight to ${city(f.to)} ${whenSaid(sandbox, f)} has been cancelled. I'm sorry about that. I can get you on another flight right away, at no cost. Shall I look?`,
    context: {
      why: `The traveler is ${chat ? "chatting" : "calling back"} after ${dropped ? "our call about this cancellation ended before it was sorted out" : "missing our call about this cancellation"}. Their booking is matched: you already know who they are and which booking it is, so don't ask for the code or their name. Your opening line said why. Help them rebook.`,
      ...cancelled(booking, segment),
    },
  };
}

/**
 * Two separate conversations per visitor, each with its own chain of resumed interactions:
 *   assistant        the assistant (Skye) in the side panel, helping on the page.
 * and the support conversation with the support agent (Alex), however it's reached:
 *   support_call     a phone call to Soniox Air support (Call now, Call back).
 *   support_answer   answering the airline's call about a cancellation.
 *   support_chat     a chat with support, typed.
 */
const sessionInput = z.strictObject({
  kind: z.enum(["assistant", "support_call", "support_answer", "support_chat"]),
  tab: z.enum(["book", "manage", "support"]).optional(),
  /** The booking open on screen when the session starts: the agent takes it as context instead of asking for the code. */
  booking: z.string().max(12).optional(),
  /** The browser's IANA time zone: Omnio then knows the traveler's local date and time. */
  timezone: z.string().max(64).optional(),
  /** The connection dropped: the session goes on where it was. */
  dropped: z.boolean().optional(),
});

/**
 * The booking the traveler has open on screen as the session starts, if it's
 * theirs and the call isn't already about a cancellation (that has its own
 * opening). Like caller ID: the agent knows which booking it's about.
 */
function openBooking(sandbox: string, code: string | undefined) {
  if (!code) {
    return null;
  }
  try {
    const booking = service.booking(sandbox, code);
    const next = booking.segments.find((s) => s.status === "confirmed" || s.status === "cancelled") ?? booking.segments[0];

    return { booking, next };
  } catch {
    return null;
  }
}

const SUPPORT_FIRST = `Soniox Air support, this is ${ALEX}. How can I help?`;
const SUPPORT_AGAIN = `Soniox Air support, ${ALEX} again. How can I help?`;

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
      const chat = input.kind === "support_chat";
      const agent = support ? SUPPORT_AGENT : ASSISTANT;
      // Each conversation remembers the setup (agent, instructions, tools, voice) it started with.
      const setup = SETUP[agent.id];
      const convo = service.conversation(key);
      const resumable = Boolean(convo.interactionId && convo.setup === setup);
      // Answering the airline's call marks it answered: once per session, whichever conversation it gets.
      const answered = input.kind === "support_answer" ? outboundOpening(sandbox) : null;
      /** What the session opens with. `resuming`: the agent remembers the earlier conversation, so it may say "again". */
      const sessionFor = (resuming: boolean) => {
        const outbound = !support ? null : (answered ?? callbackOpening(sandbox, resuming, chat));
        const open = outbound ? null : openBooking(sandbox, input.booking);
        const openSaid = open?.next ? ` I can see your booking for the flight to ${city(open.next.flight.to)} ${whenSaid(sandbox, open.next.flight)}.` : "";
        const opening =
          outbound?.opening ??
          (support
            ? open
              ? `Soniox Air support, this is ${ALEX}${resuming ? " again" : ""}. Hi ${open.booking.passengers[0]?.firstName ?? ""}!${openSaid} How can I help with it?`.replace(" !", "!")
              : resuming
                ? SUPPORT_AGAIN
                : SUPPORT_FIRST
            : resuming
              ? OPENING_AGAIN
              : OPENING_FIRST);

        return { outbound, open, opening: { mode: "agent" as const, text: opening } };
      };
      /**
       * The `session` state: how this conversation started (the channel, the reason for a
       * support call). The server owns this one name; the page owns the rest (web/app-state.ts).
       * Sent whole on every create and resume, so a resumed conversation never keeps an old one.
       */
      const sessionState = (resuming: boolean) => {
        const { outbound, open } = sessionFor(resuming);

        return {
          session: JSON.stringify({
            conversation: resuming ? "resumed: the traveler came back to an earlier conversation. Bookings and flights may have changed since: re-read them with tools." : "new",
            channel: chat
              ? "A typed chat with Soniox Air support. The traveler sees only the Support screen."
              : support
                ? "A phone call with Soniox Air support. The caller sees only the Support screen."
                : "The assistant panel in the Soniox Air app, next to the page the traveler is using.",
            ...(outbound ? { cancelled_flight_call: outbound.context } : {}),
            ...(open
              ? {
                  open_booking: {
                    note: support
                      ? "The traveler has this booking open on their Support screen and is contacting you from it, so you know who they are and which booking it is: don't ask for the code or their name. Your opening line named it."
                      : "The traveler had this booking open on screen as the session started. If they ask about a booking, it's likely this one: confirm rather than ask for the code.",
                    booking_code: open.booking.code,
                    last_name: open.booking.lastName,
                  },
                }
              : {}),
          }),
        };
      };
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
        const config = { ...perSession, opening: input.dropped ? { mode: "agent" as const } : sessionFor(true).opening, initial_state: sessionState(true) };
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
      // A conversation that could not be resumed opens as a first one: the agent remembers nothing of the earlier one.
      const { opening } = sessionFor(resumed);
      grant ??= await createInteraction({
        ...perSession,
        opening,
        initial_state: sessionState(false),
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
