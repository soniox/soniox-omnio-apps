// McSoniox backend: only creates the interaction. The menu is a JSON file and
// the order lives in the browser (localStorage); every tool runs on the page,
// and Sunny sees both as the app's state (`menu`, `order`), not in her
// instructions. Mounted at /api/food-order.
import { readFileSync } from "node:fs";
import type { FastifyPluginAsync } from "fastify";
import { createInteraction, resumeDropped } from "../../../shared/server/index.ts";
import { menuForAgent } from "../shared/order.ts";
import { recognitionContext } from "./recognition.ts";
import { TOOLS } from "./tools.ts";

/** Re-read on every conversation, so an edit takes effect without restarting the server. */
const instructions = () => readFileSync(new URL("instructions.md", import.meta.url), "utf8");

const OPENING = "Hi, welcome to McSoniox! I'm Sunny. What can I get started for you?";
/** A reload mid-order: the order is still on the page. */
const OPENING_MID_ORDER = "Welcome back to McSoniox! I've still got your order up on the screen. What else can I get you?";

const MAX_DURATION_MS = 15 * 60 * 1000;

const plugin: FastifyPluginAsync = async (app) => {
  app.post<{ Body: { mid_order?: unknown } }>("/interactions", async (req) =>
    (await resumeDropped(req, { max_duration_ms: MAX_DURATION_MS })) ??
    createInteraction({
      instructions: instructions(),
      // The menu from Sunny's first turn, so she needs no tool call before answering. The
      // page sends the same, and the order, once connected.
      initial_state: { menu: JSON.stringify(menuForAgent()) },
      recognition_context: recognitionContext(),
      tools: TOOLS,
      opening: { mode: "agent", text: req.body?.mid_order === true ? OPENING_MID_ORDER : OPENING },
      user_events_enabled: true,
      // The card reader's answer (approved or declined) comes from the payment system, not the customer.
      system_events_enabled: true,
      client_reference_id: req.visitorId,
      max_duration_ms: MAX_DURATION_MS,
    }),
  );
};

export default plugin;
