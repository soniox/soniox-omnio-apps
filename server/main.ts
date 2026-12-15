// The one Node backend. Mounts every app listed in apps.json that has an
// `apps/<path>/server/index.ts` (default export: a Fastify plugin) under `/api/<path>`.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import Fastify from "fastify";
import { analytics, deployment, docsUrl, registerErrorHandler, registerVisitor } from "../shared/server/index.ts";

const root = join(import.meta.dirname, "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

type AppEntry = {
  path: string;
  title: string;
  /** Shown on the launcher. False hides an app that isn't ready; its URL still works. */
  visible: boolean;
  tooltip?: string;
  thumbnail?: string | null;
  /** The folder it is in. */
  folder: string;
};

/** The apps listed in `file`, checked. */
function readApps(file: string, folder: string): AppEntry[] {
  const { apps } = JSON.parse(readFileSync(join(root, file), "utf8")) as { apps: AppEntry[] };
  for (const entry of apps) {
    if (!/^[a-z0-9-]+$/.test(entry.path)) throw new Error(`${file}: invalid app path "${entry.path}"`);
    if (typeof entry.visible !== "boolean") throw new Error(`${file}: app "${entry.path}" needs "visible": true or false`);
  }
  return apps.map((entry) => ({ ...entry, folder: join(root, folder, entry.path) }));
}

const apps = readApps("apps.json", "apps");
const repeated = apps.find((entry, i) => apps.findIndex((other) => other.path === entry.path) !== i);
if (repeated) throw new Error(`app "${repeated.path}" is listed twice`);

const app = Fastify({ logger: { level: "warn" } });
app.get("/healthz", async () => ({ ok: true }));
await app.register(cookie);
// One WebSocket server for every app that needs one. A second registration would race it on every upgrade.
await app.register(websocket, { options: { maxPayload: 1 << 20 } });
registerVisitor(app);
registerErrorHandler(app);

app.get("/api/apps", async () => ({
  env: deployment(),
  // The DebugPanel and the message log it reads: only where the showcase is developed.
  debug: deployment() !== "prod",
  docs_url: docsUrl(),
  // Where the browser sends usage events, or null: none.
  analytics: analytics(),
  apps: apps.map(({ folder: _folder, ...entry }) => entry),
}));

for (const entry of apps) {
  const file = join(entry.folder, "server", "index.ts");
  if (!existsSync(file)) continue; // frontend-only app
  const mod = await import(pathToFileURL(file).href);
  await app.register(mod.default, { prefix: `/api/${entry.path}` });
  console.log(`mounted /api/${entry.path}`);
}

// Production: serve the built frontend from the same origin.
const dist = join(root, "dist");
if (process.env.NODE_ENV === "production" && existsSync(dist)) {
  await app.register(fastifyStatic, { root: dist });
  app.setNotFoundHandler((req, reply) =>
    req.url.startsWith("/api/")
      ? reply.status(404).send({ error: "not_found", message: "No such API route" })
      : reply.sendFile("index.html"),
  );
}

const WITHOUT_KEY = "SONIOX_API_KEY is not set: starting a conversation will fail.";
const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: process.env.HOST ?? "127.0.0.1" });
console.log(`backend listening on http://127.0.0.1:${port} (${deployment()})`);
if (!process.env.SONIOX_API_KEY) console.warn(WITHOUT_KEY);
