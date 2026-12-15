// Car dealer backend, mounted at /api/car-dealer: creates the call with Jenna,
// runs the dealership's tools against the inventory, and keeps each call's
// deal in SQLite, per visitor.
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync } from "fastify";
import { createInteraction, resumeDropped, SonioxApiError } from "../../../shared/server/index.ts";
import { LOAN_TERMS, type LoanTerm } from "../shared/financing.ts";
import { continueCall, hasCall, latestTestDrive, resetVisitor, startCall, updateCall } from "./calls.ts";
import { inventorySummary } from "./cars.ts";
import { instructions, OPENING, recognitionContext, TIMEZONE } from "./prompt.ts";
import { omnioTools, runTool, ToolError } from "./tools.ts";

/** Jenna's cloned voice, a custom voice of your Soniox project. Without it, Jenna speaks with SONIOX_VOICE. */
const JENNA_VOICE = process.env.CAR_DEALER_VOICE;
const VOICE_ERRORS = new Set(["voice_not_found", "voice_not_ready", "voice_not_prepared", "voice_failed"]);

const MAX_DURATION_MS = 20 * 60 * 1000;

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

const plugin: FastifyPluginAsync = async (app) => {
  await app.register(fastifyStatic, {
    root: join(import.meta.dirname, "..", "images"),
    prefix: "/images/",
    decorateReply: false,
    maxAge: "1d",
  });

  app.get("/visit", async (req) => ({
    available: inventorySummary().total,
    testDrive: latestTestDrive(req.visitorId),
  }));

  app.post("/reset", async (req) => {
    resetVisitor(req.visitorId);

    return { testDrive: null };
  });

  app.post<{ Body: { resume_interaction_id?: unknown } }>("/interactions", async (req) => {
    const resumed = await resumeDropped(req, { max_duration_ms: MAX_DURATION_MS });
    if (resumed) {
      // The deal so far goes on under the new interaction's id.
      continueCall(req.visitorId, String(req.body.resume_interaction_id), resumed.interaction_id);

      return resumed;
    }
    const config = {
      instructions: instructions(),
      recognition_context: recognitionContext(),
      tools: omnioTools,
      opening: { mode: "agent" as const, text: OPENING },
      timezone: TIMEZONE,
      typing_enabled: true,
      user_events_enabled: true,
      client_reference_id: req.visitorId,
      max_duration_ms: MAX_DURATION_MS,
    };
    let fallback = "";
    const grant = await createInteraction(JENNA_VOICE ? { ...config, voice: JENNA_VOICE } : config).catch((e: unknown) => {
      if (e instanceof SonioxApiError && VOICE_ERRORS.has(e.errorType)) {
        fallback = ` (Jenna's voice: ${e.errorType})`;
        app.log.warn(`car-dealer: Jenna's voice unavailable (${e.errorType}), using the preset voice`);

        return createInteraction(config);
      }
      throw e;
    });
    startCall(req.visitorId, grant.interaction_id);
    // The voice actually used: the DebugPanel can pick another one.
    const used = grant.details?.Voice;
    const voice = JENNA_VOICE && used === JENNA_VOICE ? "Jenna (cloned voice)" : `${used ?? "preset"}${fallback}`;

    return { ...grant, voice };
  });

  // The customer tapped another term on the loan card: it becomes the plan on
  // file, the same state show_financing and confirm_deal use.
  app.post<{ Body: { interaction_id?: unknown; term_months?: unknown } }>("/loan-term", async (req) => {
    const interactionId = req.body?.interaction_id;
    const term = req.body?.term_months;
    if (typeof interactionId !== "string" || !hasCall(req.visitorId, interactionId)) {
      throw httpError(404, "No such call.");
    }
    if (!LOAN_TERMS.includes(term as LoanTerm)) {
      throw httpError(400, `term_months must be one of ${LOAN_TERMS.join(", ")}.`);
    }

    return updateCall(req.visitorId, interactionId, (state) => {
      if (!state.financing) {
        throw httpError(409, "There is no loan on the table yet.");
      }
      state.financing.termMonths = term as LoanTerm;

      return { financing: state.financing };
    });
  });

  // The browser runs every tool call Omnio makes. The ones that need the
  // inventory or the dealer's prices come here; the call must be this visitor's.
  app.post<{ Params: { name: string }; Body: { interaction_id?: unknown; arguments?: unknown } }>(
    "/tools/:name",
    async (req) => {
      const interactionId = req.body?.interaction_id;
      if (typeof interactionId !== "string" || !hasCall(req.visitorId, interactionId)) {
        throw httpError(404, "No such call.");
      }
      try {
        return await runTool(req.params.name, req.body.arguments, { visitor: req.visitorId, interactionId });
      } catch (e) {
        if (e instanceof ToolError) {
          throw httpError(422, e.message);
        }
        throw e;
      }
    },
  );
};

export default plugin;
