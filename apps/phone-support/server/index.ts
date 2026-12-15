// Phone support backend, mounted at /api/phone-support: the support system
// (tickets, the technician, the callback) and the phone line gateway.
//   GET  /state, /events (SSE), POST /reset       the visitor's sandbox
//   POST /calls                                   dial the support line → a handset grant
//
// Every call resumes the visitor's one conversation (server/line.ts), so the
// agent remembers the earlier calls. Reset starts a new conversation.
//   POST /callback/start                          Outbound: Soniox Broadband calls back now
//   POST /callback/answer, /callback/decline      the callback ringing on the softphone
//   POST /controls, /tickets/:id/fix, /tickets/:id/ring   demo controls
//   GET  /line (WebSocket)                        the phone line (server/line.ts)
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { openAppDb } from "../../../shared/server/index.ts";
import { CUSTOMER } from "../fixtures/seed.ts";
import { SUPPORT_LINE, type Ticket } from "../shared/types.ts";
import { type CallSetup, issueCall, registerLine } from "./line.ts";
import { SCHEMA, SupportError, SupportService } from "./service.ts";
import { type CallContext, TOOLS } from "./tools.ts";

const service = new SupportService(openAppDb(join(import.meta.dirname, ".."), SCHEMA));

const fill = (file: string, values: Record<string, string>) =>
  readFileSync(new URL(file, import.meta.url), "utf8").replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "");

const OPENING = "Soniox Broadband support, this is Alex. How can I help?";

/**
 * What Alex says when the customer picks up our call. The opening is the only
 * part of a resumed interaction that changes per call, so it carries why we're
 * calling: it's the agent's own first line, and the rest follows from it.
 */
function outboundOpening(ticket: Ticket) {
  const street = ticket.address || "your home";
  if (ticket.source === "detected") {
    return `Hi, this is Alex from Soniox Broadband. We noticed an outage on your internet line earlier today, and our technician has just fixed it. Do you have a moment to check that your internet is working?`;
  }
  if (ticket.visits > 1) {
    return `Hi, it's Alex from Soniox Broadband again. Our technician went back out to ${street} and has fixed the line. Could you check whether your internet is working now?`;
  }

  return `Hi, this is Alex from Soniox Broadband, calling back about the outage you reported at ${street}. Good news: our technician has fixed it. Is your internet working again?`;
}

const instructions = () =>
  fill("./instructions.md", {
    caller_id: CUSTOMER.phone,
    caller_last_four: CUSTOMER.phone.replace(/\D/g, "").slice(-4).split("").join(" "),
    support_number: SUPPORT_LINE.number,
  });

/** One call in the visitor's conversation: resume it if there is one. */
/**
 * One call in the visitor's conversation: resume it if there is one. A resumed
 * interaction keeps the instructions and tools it started with, so when those
 * have changed since, the call starts a fresh conversation instead: an edit to
 * the instructions always takes effect on the next call.
 */
function call(context: CallContext, opening: CallSetup["opening"]): CallSetup {
  const text = instructions();
  const version = createHash("sha256").update(text).update(JSON.stringify(TOOLS)).digest("hex").slice(0, 16);
  const saved = service.conversation(context.visitor);
  return {
    context,
    instructions: text,
    tools: TOOLS,
    opening,
    resumeFrom: saved.version === version ? saved.interactionId : null,
    onConnected: (interactionId) => service.saveConversation(context.visitor, interactionId, version),
  };
}

/** What the handset needs to join: the same shape as a Soniox grant, pointing at our gateway. */
function grant(req: FastifyRequest, setup: CallSetup) {
  const host = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "localhost");
  const secure = req.headers["x-forwarded-proto"] === "https" || req.protocol === "https";

  return {
    interaction_id: "connecting",
    ws_url: `${secure ? "wss" : "ws"}://${host}/api/phone-support/line`,
    temp_api_key: issueCall(setup),
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    // The gateway runs every tool: the handset hears of each call by its `tool_start` alone.
    tool_kinds: Object.fromEntries(TOOLS.flatMap((tool) => (tool.type === "mcp" ? [] : [[tool.name, "backend"]]))),
  };
}

function fail(reply: FastifyReply, e: unknown) {
  if (e instanceof SupportError) {
    return reply.status(e.status).send({ error: e.code, message: e.message });
  }
  throw e;
}

const plugin: FastifyPluginAsync = async (app) => {
  app.get("/state", async (req) => service.state(req.visitorId));

  app.get("/events", async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    const push = () => res.write(`event: state\ndata: ${JSON.stringify(service.state(req.visitorId))}\n\n`);
    push();
    const off = service.onChange((sandbox) => sandbox === req.visitorId && push());
    const keepalive = setInterval(() => res.write(": keepalive\n\n"), 20_000);
    req.raw.on("close", () => {
      clearInterval(keepalive);
      off();
    });
  });

  app.post("/reset", async (req) => {
    service.reset(req.visitorId);

    return service.state(req.visitorId);
  });

  // The customer dials the support line.
  app.post("/calls", async (req) =>
    grant(req, call({ visitor: req.visitorId, kind: "inbound", callerNumber: CUSTOMER.phone, ticketId: null }, { mode: "agent", text: OPENING })),
  );

  // Outbound: ring the softphone now (the page's Inbound/Outbound switch).
  app.post("/callback/start", async (req) => {
    service.callNow(req.visitorId);

    return service.state(req.visitorId);
  });

  // The customer picks up our call. Alex speaks first and says why he's calling.
  app.post("/callback/answer", async (req, reply) => {
    try {
      const ticket = service.answerCallback(req.visitorId);

      return grant(
        req,
        call(
          { visitor: req.visitorId, kind: "outbound", callerNumber: ticket.callbackNumber, ticketId: ticket.ticketId },
          { mode: "agent", text: outboundOpening(ticket) },
        ),
      );
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.post("/callback/decline", async (req) => {
    service.declineCallback(req.visitorId);

    return service.state(req.visitorId);
  });

  app.post<{ Body: { fix_after_s?: unknown } }>("/controls", async (req) => {
    if (typeof req.body?.fix_after_s === "number") {
      service.setFixAfter(req.visitorId, req.body.fix_after_s);
    }

    return service.state(req.visitorId);
  });

  app.post<{ Params: { id: string } }>("/tickets/:id/fix", async (req, reply) => {
    try {
      service.fixNow(req.visitorId, req.params.id);

      return service.state(req.visitorId);
    } catch (e) {
      return fail(reply, e);
    }
  });

  app.post<{ Params: { id: string } }>("/tickets/:id/ring", async (req, reply) => {
    try {
      service.ringAgain(req.visitorId, req.params.id);

      return service.state(req.visitorId);
    } catch (e) {
      return fail(reply, e);
    }
  });

  await registerLine(app, service);
};

export default plugin;
