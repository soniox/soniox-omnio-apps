// Simple garage backend: creates the voice guide's interaction. The job
// itself lives in the browser (web/job-store.ts), which sends it here (its
// faults, for the complaints; the faults the glasses have marked; the faults
// fixed; the parts reported to the guide) so that a session started mid-job is
// coherent. The guide is always on: the browser starts it with the page and
// starts it again when it ends; it speaks with the voice Rodrigo.
// Mounted at /api/simple-garage.
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { createInteraction, resumeDropped, SonioxApiError } from "../../../shared/server/index.ts";
import { CLASSIC_FAULTS, isPartId, isValidJob, type PartId } from "../shared/parts.ts";
import { buildInstructions, openingLine, RECOGNITION_CONTEXT, TOOLS } from "./agent.ts";

/** The guide's voice. The DebugPanel's voice picker still wins, for trying others. */
const VOICE = process.env.SIMPLE_GARAGE_VOICE ?? "Rodrigo";
/** A voice that cannot be used: the conversation goes on with the default voice rather than failing. */
const VOICE_ERRORS = new Set(["voice_not_found", "voice_not_ready", "voice_not_prepared", "voice_failed"]);

const MAX_DURATION_MS = 2 * 60 * 60 * 1000;

const ids = z.array(z.string().max(64)).max(32).optional();
// faults: this job's faults; found: the faults the glasses marked; reported: the parts the technician reported (any part); fixed: the faults fixed.
const Body = z.object({ faults: ids, found: ids, reported: ids, fixed: ids }).partial();

const parts = (list: string[] | undefined): PartId[] => [...new Set((list ?? []).filter(isPartId))];

const plugin: FastifyPluginAsync = async (app) => {
  app.post("/interactions", async (req) => {
    // Always on: after a dropped connection it goes on quietly.
    const resumed = await resumeDropped(req, { opening: { mode: "user" }, max_duration_ms: MAX_DURATION_MS });
    if (resumed) return resumed;
    const body = Body.safeParse(req.body ?? {});
    const data = body.success ? body.data : {};
    const sent = data.faults ?? [];
    const jobFaults: PartId[] = isValidJob(sent) ? sent : [...CLASSIC_FAULTS];
    const ofJob = (list: string[] | undefined) => parts(list).filter((id) => jobFaults.includes(id));
    const progress = { faults: jobFaults, found: ofJob(data.found), reported: parts(data.reported), fixed: ofJob(data.fixed) };
    const config = {
      instructions: buildInstructions(progress),
      tools: TOOLS,
      opening: { mode: "agent" as const, text: openingLine(progress) },
      recognition_context: RECOGNITION_CONTEXT,
      timezone: "Europe/London",
      // Voice only: the HUD has no box to type in.
      typing_enabled: false,
      user_events_enabled: true,
      system_events_enabled: true,
      client_reference_id: req.visitorId,
      max_duration_ms: MAX_DURATION_MS,
    };
    return createInteraction({ ...config, voice: VOICE }).catch((e: unknown) => {
      if (e instanceof SonioxApiError && VOICE_ERRORS.has(e.errorType)) {
        app.log.warn(`simple-garage: voice ${VOICE} unavailable (${e.errorType}), using the default voice`);
        return createInteraction(config);
      }
      throw e;
    });
  });
};

export default plugin;
