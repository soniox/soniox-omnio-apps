// The showcase's server helpers over the Soniox Node SDK (@soniox/node): create and
// resume interactions with the DebugPanel's choices and extras, the visitor sandbox, and an app's SQLite file.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type ResumeInteractionPayload, SonioxHttpError, SonioxNodeClient } from "@soniox/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type {
  AudioChoice,
  OmnioOptions,
  InteractionConfig,
  InteractionGrant,
  RecognitionContext,
  Tool,
  ToolKind,
} from "../protocol.ts";

import { SonioxApiError } from "./errors.ts";

export type * from "../protocol.ts";
export { SonioxApiError } from "./errors.ts";

/** What the current request's visitor picked in the DebugPanel's Settings tab; unset is the default. */
export type DebugChoice = {
  model?: string;
  voice?: string;
  /** How fast Omnio speaks, 0.7 to 1.3; 1 is the voice's normal speed. */
  speed?: number;
  /** Omnio's own voice isolation on the server (`voice_isolation_enabled`), not the browser's processing. */
  voiceIsolation?: boolean;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  /** Any other choice the panel stored, by name. */
  other: (name: string) => string | undefined;
};

/**
 * Where the showcase runs: `SHOWCASE_ENV` (`local`, `dev` or `prod`), else `local`.
 * The DebugPanel and its message log are only on in `local` and `dev`.
 */
export function deployment(): "local" | "dev" | "prod" {
  const env = process.env.SHOWCASE_ENV?.trim().toLowerCase();
  if (env === "local" || env === "dev" || env === "prod") return env;
  return "local";
}

/** The docs the DebugPanel links: `DOCS_URL`, else the public ones. Without a trailing slash; a bare host gets `https://`. */
export const docsUrl = (): string => webAddress(process.env.DOCS_URL || "https://docs.soniox.com");

/**
 * Where the browser sends usage events: PostHog with `POSTHOG_KEY` (a project API key, which
 * is public), at `POSTHOG_HOST` (default PostHog's US cloud). Null without a key: no analytics.
 */
export function analytics(): { key: string; host: string } | null {
  const key = process.env.POSTHOG_KEY?.trim();
  return key ? { key, host: webAddress(process.env.POSTHOG_HOST || "https://us.i.posthog.com") } : null;
}

function webAddress(address: string): string {
  const url = address.trim();
  return (/^https?:\/\//.test(url) ? url : `https://${url}`).replace(/\/+$/, "");
}

// ── Soniox REST API, through the SDK ─────────────────────────────────────────

/** The Soniox REST API's base URL, without a trailing slash. A bare host gets `https://`. */
export function apiBase(): string {
  return webAddress(process.env.SONIOX_API_BASE_URL || "https://api.soniox.com");
}

let client: SonioxNodeClient | undefined;

/**
 * The Soniox Node SDK client for this backend: SONIOX_API_KEY on SONIOX_API_BASE_URL.
 * The helpers below go through it; an app may use it directly for anything they don't cover.
 */
export function soniox(): SonioxNodeClient {
  const key = process.env.SONIOX_API_KEY;
  if (!key) throw new SonioxApiError(500, "missing_api_key", "SONIOX_API_KEY is not set. See .env.example.", null);
  client ??= new SonioxNodeClient({ api_key: key, base_url: apiBase() });
  return client;
}

/** Runs an SDK call, and turns its HTTP error into a SonioxApiError with the API's message. */
async function api<T>(call: (client: SonioxNodeClient) => Promise<T>): Promise<T> {
  try {
    return await call(soniox());
  } catch (e) {
    throw e instanceof SonioxHttpError ? SonioxApiError.fromHttpError(e) : e;
  }
}

let defaultModel: Promise<string> | undefined;

/** SONIOX_OMNIO_MODEL, or the first model the configured API offers. */
function resolveModel(): Promise<string> {
  if (process.env.SONIOX_OMNIO_MODEL) return Promise.resolve(process.env.SONIOX_OMNIO_MODEL);
  defaultModel ??= api((c) => c.interactions.listModels()).then((models) => {
    if (!models[0]) throw new SonioxApiError(500, "model_not_available", "No interaction models available.", models);
    return models[0].id;
  });
  defaultModel.catch(() => (defaultModel = undefined));
  return defaultModel;
}

/** SONIOX_VOICE, or Emma. */
const defaultVoice = () => process.env.SONIOX_VOICE ?? "Emma";

/** The API's limit on `instructions` and the tools' definitions together, in characters. */
export const INSTRUCTIONS_AND_TOOLS_LIMIT = 32_000;

/**
 * The characters that the tools count toward INSTRUCTIONS_AND_TOOLS_LIMIT: the name, the
 * description and the serialized `parameters` of each function and webhook tool. An MCP
 * server's tools count too, once Soniox lists them when the interaction starts; they are
 * not known here, so an MCP server counts 0.
 */
export function toolDefinitionChars(tools: readonly Tool[]): number {
  return tools.reduce((n, t) => n + (t.type === "mcp" ? 0 : t.name.length + (t.description ?? "").length + JSON.stringify(t.parameters ?? {}).length), 0);
}

function toolKinds(tools: readonly Tool[] | undefined): Record<string, ToolKind> {
  return Object.fromEntries((tools ?? []).map((t): [string, ToolKind] => [t.type === "mcp" ? t.server_label : t.name, t.type]));
}

/**
 * Create an interaction for a browser to join, with `soniox().interactions.createGrant`.
 * `model` and `voice` default to the environment's, and the
 * DebugPanel's choice wins over both, and over the app's `speed` and `voice_isolation_enabled`; audio defaults to what the SDK's browser
 * client records and plays (16 kHz PCM in, 24 kHz PCM out). Hand the returned grant
 * to the frontend.
 */
export async function createInteraction(
  config: Omit<InteractionConfig, "model" | "voice"> & { model?: string; voice?: string },
): Promise<InteractionGrant> {
  // What the visitor picked in the DebugPanel wins over the app's and the environment's choice.
  const choice = debugChoices();

  const model = choice.model ?? config.model ?? (await resolveModel());
  const voice = choice.voice ?? config.voice ?? defaultVoice();
  const speed = choice.speed ?? config.speed ?? undefined;
  const isolation = choice.voiceIsolation ?? config.voice_isolation_enabled ?? undefined;
  const grant = await api((c) =>
    c.interactions.createGrant({
      ...config,
      model,
      voice,
      ...(speed !== undefined ? { speed } : {}),
      ...(isolation !== undefined ? { voice_isolation_enabled: isolation } : {}),
    }),
  );
  return {
    ...grant,
    details: {
      API: `Interactions API (${new URL(apiBase()).host})`,
      Model: model,
      Voice: voice,
      Speed: speed === undefined ? "the model's default" : String(speed),
      "Omnio voice isolation": isolationLabel(isolation),
      Transport: config.transport === "webrtc" ? "WebRTC" : "WebSocket",
    },
    recognition_context: config.recognition_context ?? null,
    tool_kinds: toolKinds(config.tools),
  };
}

/** Omnio's voice isolation as the DebugPanel shows it. */
function isolationLabel(value: boolean | null | undefined): string {
  return value === true ? "on" : value === false ? "off" : "the model's default";
}

// ── Stored interactions: resume, read ─────────────────────────────────────

/** How long a resume waits for an interaction that is still ending, just after its client hung up or dropped. */
const RESUME_WAIT_MS = 5_000;

/**
 * Continue an ended interaction in a new one, with `soniox().interactions.resumeGrant`.
 * The new interaction keeps the instructions, tools and voice of the old one;
 * `config` can only restate facts about the new connection, such as `opening`
 * and `timezone`, and the app's `initial_state` as it is now (a resume doesn't
 * inherit the old one's). Returns a grant like `createInteraction`. Only an
 * interaction that has ended, and that a client had connected to, can be resumed;
 * one that is still ending (the browser just hung up) is waited for, up to 5 s.
 * Throws a 404 SonioxApiError when Soniox no longer has it.
 */
export async function resumeInteraction(interactionId: string, config: ResumeInteractionPayload = {}): Promise<InteractionGrant> {
  const [grant, resumed] = await Promise.all([
    api((c) => c.interactions.resumeGrant(interactionId, config, { wait_for_end_ms: RESUME_WAIT_MS })),
    // Only for the DebugPanel: the recognition context carries over. Failing to read it doesn't stop the resume.
    api((c) => c.interactions.get(interactionId)).catch(() => null),
  ]);
  return {
    ...grant,
    details: {
      API: `Interactions API (${new URL(apiBase()).host})`,
      ...(resumed ? { Model: resumed.model } : {}),
      "Resumed from": interactionId,
      // A resume keeps the voice isolation the conversation started with, whatever the DebugPanel says now.
      ...(resumed?.config
        ? { "Omnio voice isolation": `${isolationLabel((resumed.config as { voice_isolation_enabled?: boolean | null }).voice_isolation_enabled)}, kept from the resumed interaction` }
        : {}),
    },
    recognition_context: resumed?.config ? (resumed.config.recognition_context ?? null) : undefined,
    // The stored tools, masked but with their names and types: who runs each, for the DebugPanel.
    tool_kinds: toolKinds((resumed?.config?.tools ?? []) as Tool[]),
  };
}

/** Whether a resume was refused because the interaction hasn't ended yet: Soniox can notice a dropped connection later than the browser. */
export function isStillEnding(e: unknown): boolean {
  return e instanceof SonioxApiError && e.errorType === "interaction_in_progress";
}

/**
 * Continue a conversation whose connection dropped, when the request holds the fields of
 * `resumeFields` (shared/react); null when it doesn't, so the app creates an interaction:
 * `(await resumeDropped(req, { max_duration_ms })) ?? createInteraction({ ... })`. Omnio picks
 * the conversation back up, unless `config.opening` says otherwise. Only the visitor whose
 * `client_reference_id` the interaction has may resume it; for anyone else it's a 404. Pass
 * the `max_duration_ms` again: a resume doesn't inherit it.
 */
export async function resumeDropped(req: Pick<FastifyRequest, "body" | "visitorId">, config: ResumeInteractionPayload = {}): Promise<InteractionGrant | null> {
  const { resume_interaction_id: id, initial_state } = (req.body ?? {}) as { resume_interaction_id?: unknown; initial_state?: unknown };
  if (id === undefined || id === null) return null;
  if (typeof id !== "string" || !/^[\w-]{8,80}$/.test(id) || (await getInteractionReference(id)) !== req.visitorId) {
    throw new SonioxApiError(404, "interaction_not_found", "That conversation can't be continued. Start a new one.", null);
  }
  return resumeInteraction(id, {
    opening: { mode: "agent" },
    client_reference_id: req.visitorId,
    ...(initial_state && typeof initial_state === "object" && Object.keys(initial_state).length > 0
      ? { initial_state: initial_state as ResumeInteractionPayload["initial_state"] }
      : {}),
    ...config,
  });
}

/** Status, timing, end reason and config of one interaction. Throws a 404 SonioxApiError if Soniox no longer has it. */
export async function getInteraction(interactionId: string) {
  const found = await api((c) => c.interactions.get(interactionId));
  if (!found) throw new SonioxApiError(404, "interaction_not_found", "There is no such interaction.", null);
  return found.toJSON();
}

/**
 * The `client_reference_id` an interaction was created with, for checking who owns it.
 * Throws a 404 SonioxApiError if there is no such interaction.
 */
export async function getInteractionReference(interactionId: string): Promise<string | null> {
  return (await getInteraction(interactionId)).client_reference_id ?? null;
}

// ── Visitor sandbox ──────────────────────────────────────────────────────────

const VISITOR_COOKIE = "showcase_visitor";

declare module "fastify" {
  interface FastifyRequest {
    /** Opaque per-browser id. Namespace every stored row with it. */
    visitorId: string;
  }
}

/** Gives every request a `visitorId` from an HttpOnly cookie. Needs @fastify/cookie. */
export function registerVisitor(app: FastifyInstance): void {
  const issue = (req: FastifyRequest, reply: FastifyReply) => {
    const id = randomUUID();
    reply.setCookie(VISITOR_COOKIE, id, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production" && req.protocol === "https",
      maxAge: 60 * 60 * 24 * 30,
    });
    return id;
  };
  const valid = (id: string | undefined): id is string => !!id && /^[0-9a-f-]{36}$/.test(id);

  app.decorateRequest("visitorId", "");
  app.addHook("onRequest", async (req: FastifyRequest, reply: FastifyReply) => {
    const id = req.cookies[VISITOR_COOKIE];
    req.visitorId = valid(id) ? id : issue(req, reply);
  });

  // Every page load starts over (web/main.tsx calls this before any app renders):
  // the visitor gets a new id, so a new sandbox in every app, and the old one's rows are deleted.
  app.post("/api/_visitor/new", async (req, reply) => {
    const old = req.cookies[VISITOR_COOKIE];
    if (valid(old)) purgeVisitor(old);
    req.visitorId = issue(req, reply);
    return { ok: true };
  });

  // The DebugPanel's Settings tab stores its choices in cookies (`showcase_<name>`),
  // only where they differ from the default. Running the route handler inside
  // this scope lets createInteraction find the choice without any app passing it
  // along. (preHandler, not onRequest: body parsing in between would lose the scope.)
  app.addHook("preHandler", (req, _reply, done) => {
    const prefix = "showcase_";
    const pick = (name: string) => {
      const value = req.cookies[`${prefix}${name}`];
      return value && /^[\w .:@()+-]{1,128}$/.test(value) ? value : undefined;
    };
    const toggle = (name: string) => {
      const value = pick(name);
      return value === "on" ? true : value === "off" ? false : undefined;
    };
    const speed = (name: string) => {
      const value = pick(name);
      const n = value && /^[01]\.\d{1,2}$/.test(value) ? Number(value) : NaN;
      return n >= SPEED_MIN && n <= SPEED_MAX ? n : undefined;
    };
    // The voice is each app's own: its requests come under /api/<path>/.
    const app = /^\/api\/([a-z0-9-]+)\//.exec(req.url)?.[1];
    debugChoice.run(
      {
        model: pick("model"),
        voice: app && pick(`voice_${app}`),
        speed: speed("speed"),
        voiceIsolation: toggle("voice_isolation"),
        echoCancellation: toggle("echo_cancellation"),
        noiseSuppression: toggle("noise_suppression"),
        autoGainControl: toggle("auto_gain_control"),
        other: pick,
      },
      done,
    );
  });

  app.get("/api/_showcase/audio", () => resolveAudio(debugChoices()));

  app.get("/api/_showcase/options", async (): Promise<OmnioOptions> => {
    const models = await api((c) => c.interactions.listModels());
    return {
      models: models.map((m) => ({
        id: m.id,
        name: m.name,
        voices: m.voices.map((v) => ({ id: v.id, description: v.description ?? "" })),
      })),
      default_model: await resolveModel(),
      default_voice: defaultVoice(),
      default_speed: null,
    };
  });
}

/** The range of `speed` that the Interactions API accepts. */
const SPEED_MIN = 0.7;
const SPEED_MAX = 1.3;

const debugChoice = new AsyncLocalStorage<DebugChoice>();

/** What the current request's visitor picked in the DebugPanel. */
function debugChoices(): DebugChoice {
  return debugChoice.getStore() ?? { other: () => undefined };
}

/**
 * The visitor's microphone settings over the defaults. The browser's echo cancellation,
 * noise suppression and auto gain all rest off, so that Omnio hears the microphone as it
 * is; the visitor can turn each on in the DebugPanel.
 */
async function resolveAudio(choice: DebugChoice): Promise<AudioChoice> {
  const defaults = { echo_cancellation: false, noise_suppression: false, auto_gain_control: false };
  return {
    settings: {
      echo_cancellation: choice.echoCancellation ?? defaults.echo_cancellation,
      noise_suppression: choice.noiseSuppression ?? defaults.noise_suppression,
      auto_gain_control: choice.autoGainControl ?? defaults.auto_gain_control,
    },
    defaults,
  };
}

/**
 * Turns SonioxApiError, and an HTTP error of the Soniox SDK an app's own call let through,
 * into a JSON response the frontend can show.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((thrown: unknown, _req, reply) => {
    const err = thrown instanceof SonioxHttpError ? SonioxApiError.fromHttpError(thrown) : thrown;
    if (err instanceof SonioxApiError) {
      const status = err.status >= 400 && err.status < 500 && err.status !== 401 ? err.status : 502;
      return reply.status(status).send({ error: err.errorType, message: err.message });
    }
    const e = err as { statusCode?: number; message?: string };
    const status = e.statusCode && e.statusCode >= 400 ? e.statusCode : 500;
    if (status >= 500) app.log.error(thrown);
    return reply.status(status).send({ error: "error", message: e.message ?? "Internal error" });
  });
}

// ── App database ─────────────────────────────────────────────────────────────

/**
 * Open the app's single SQLite file, `<appDir>/data.sqlite`, and run `schema`
 * (idempotent `CREATE TABLE IF NOT EXISTS ...`). Pass `import.meta.dirname/..`
 * from `<app>/server/index.ts`.
 *
 * With DATA_DIR set (a deployment with a persistent disk), the file is
 * `$DATA_DIR/<app>.sqlite` instead.
 */
export function openAppDb(appDir: string, schema: string): DatabaseSync {
  const dataDir = process.env.DATA_DIR;
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(dataDir ? join(dataDir, `${basename(appDir)}.sqlite`) : join(appDir, "data.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(schema);
  appDbs.push(db);
  return db;
}

/** Every app's database, for purging a visitor's sandbox when they start over. */
const appDbs: DatabaseSync[] = [];

/** The columns that hold the visitor id, by the apps' conventions. */
const VISITOR_COLUMNS = ["visitor", "visitor_id", "sandbox_id"];

/**
 * Delete a visitor's rows from every app's database: rows whose `visitor`,
 * `visitor_id` or `sandbox_id` is the id, then the `sandboxes` row with it as
 * `id` (last, as the other tables hang off it). A table that refuses is skipped.
 */
function purgeVisitor(id: string): void {
  for (const db of appDbs) {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const deletes: string[] = [];
    for (const table of tables) {
      const columns = (db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table) as { name: string }[]).map((c) => c.name);
      const column = VISITOR_COLUMNS.find((c) => columns.includes(c));
      if (column) deletes.push(`DELETE FROM "${table}" WHERE "${column}" = ?`);
    }
    if (tables.includes("sandboxes")) deletes.push(`DELETE FROM "sandboxes" WHERE "id" = ?`);
    for (const sql of deletes) {
      try {
        db.prepare(sql).run(id);
      } catch (error) {
        console.warn(`purging visitor: ${sql}: ${(error as Error).message}`);
      }
    }
  }
}
