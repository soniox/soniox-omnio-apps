// Insurance backend, mounted at /api/insurance: creates the call on Soniox
// Insurance's claims line, and stands in for Insuriox's systems
// (policies and filed claims), per visitor.
import { readFileSync } from "node:fs";
import type { FastifyPluginAsync } from "fastify";
import { createInteraction, getInteractionReference, resumeInteraction, SonioxApiError } from "../../../shared/server/index.ts";
import { DAMAGE, INSURERS, type Values } from "../shared/form.ts";
import { resetVisitor, submitClaim } from "./claims.ts";
import { verifyPolicyholder } from "./policies.ts";
import { TOOLS } from "../shared/tools.ts";

const VOICE = "Iris";
/** A new call: the caller is verified first. */
const OPENING =
  "Welcome to Insuriox claims, I'm sorry you've had an accident. First, may I have your name, date of birth and policy number?";
/** A new call from someone already verified on screen (they started the form themselves). */
const OPENING_VERIFIED = "Welcome to Insuriox claims, I'm sorry you've had an accident. I can see the claim you've started, so let's go through what's left.";
/** A call that continues an earlier one (a reload, a dropped line, calling back). */
const OPENING_AGAIN = "Welcome back to Insuriox. I've still got everything from before, so let's pick up where we left off.";
const MAX_DURATION_MS = 30 * 60 * 1000;
const RECOGNITION_TERMS = [
  ...INSURERS.filter((name) => name !== "Other" && name !== "Not known"),
  "claim code",
  "VIN",
  "license plate",
  "policy number",
  "police report",
  "adjuster",
  "Toyota",
  "Camry",
  "Honda",
  "Civic",
  "Ford",
  "Chevrolet",
  "Tesla",
  "Volvo",
];

/** The instructions, re-read on every call so edits need no restart. */
const instructions = () =>
  readFileSync(new URL("./instructions.md", import.meta.url), "utf8");

/** A valid IANA zone from the browser, or Los Angeles, where the demo callers live. */
function zoneOf(timezone: unknown) {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: String(timezone) }).resolvedOptions().timeZone;
  } catch {
    return "America/Los_Angeles";
  }
}

function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const optionalText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

const plugin: FastifyPluginAsync = async (app) => {
  // `verified`: they verified on screen before calling, so the opening skips asking who they are.
  app.post<{ Body: { timezone?: unknown; verified?: unknown } }>("/interactions", async (req) =>
    createInteraction({
      voice: VOICE,
      instructions: instructions(),
      timezone: zoneOf(req.body?.timezone),
      opening: {
        mode: "agent",
        text: req.body?.verified === true ? OPENING_VERIFIED : OPENING,
      },
      recognition_context: {
        general: [
          { key: "domain", value: "car insurance claims" },
          { key: "business", value: "Insuriox" },
        ],
        text: "A caller reports a car accident: policy number, license plates, VIN, addresses, the other driver and their insurer, damage to the car.",
        terms: [...new Set([...RECOGNITION_TERMS, ...DAMAGE])],
      },
      tools: TOOLS,
      typing_enabled: true,
      user_events_enabled: true,
      client_reference_id: req.visitorId,
      max_duration_ms: MAX_DURATION_MS,
    }),
  );

  // Continue the visitor's earlier call: same conversation at Soniox, so the assistant
  // remembers everything. The browser keeps the id; only its owner may resume it.
  app.post<{ Body: { interaction_id?: unknown; timezone?: unknown } }>("/interactions/resume", async (req) => {
    const id = optionalText(req.body?.interaction_id);
    if (!id || !/^[\w-]{8,80}$/.test(id)) {
      throw httpError(400, "interaction_id is required.");
    }
    let owner;
    try {
      owner = await getInteractionReference(id);
    } catch (e) {
      if (e instanceof SonioxApiError && e.status === 404) {
        throw httpError(404, "That call is no longer stored, so it can't be continued.");
      }
      throw e;
    }
    if (owner !== req.visitorId) {
      throw httpError(404, "That call is no longer stored, so it can't be continued.");
    }
    try {
      return await resumeInteraction(id, {
        opening: { mode: "agent", text: OPENING_AGAIN },
        timezone: zoneOf(req.body?.timezone),
        typing_enabled: true,
        user_events_enabled: true,
        client_reference_id: req.visitorId,
        max_duration_ms: MAX_DURATION_MS,
      });
    } catch (e) {
      if (e instanceof SonioxApiError && e.status === 404) {
        throw httpError(404, "That call is no longer stored, so it can't be continued.");
      }
      throw e;
    }
  });

  // Who's calling: policy number, name and date of birth. On a match, what's on file for the claim form.
  app.post<{ Body: { policy_number?: unknown; full_name?: unknown; date_of_birth?: unknown } }>("/policies/verify", async (req) => {
    const number = optionalText(req.body?.policy_number);
    const name = optionalText(req.body?.full_name);
    const dateOfBirth = optionalText(req.body?.date_of_birth);
    if (!number || !name || !dateOfBirth) {
      throw httpError(400, "policy_number, full_name and date_of_birth are required.");
    }

    return verifyPolicyholder(number, name, dateOfBirth);
  });

  app.post<{ Body: { values?: unknown } }>("/claims", async (req) => {
    if (!isRecord(req.body?.values)) {
      throw httpError(400, "A claim needs its values.");
    }

    return submitClaim(req.visitorId, req.body.values as Values);
  });

  app.post("/reset", async (req) => {
    resetVisitor(req.visitorId);

    return { reset: true };
  });
};

export default plugin;
