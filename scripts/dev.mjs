// `npm run dev`: one command for the whole showcase: the backend and the frontend.
//
// `npm run serve` (--serve) starts the same without live reload: it builds the
// frontend once and starts only the backend, which serves the page, /api and
// the WebSockets on one port (8787). Code changes need a restart.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const serve = process.argv.includes("--serve");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

const port = process.env.PORT ?? "8787";
const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  setTimeout(() => process.exit(code), 1500).unref();
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

const env = { ...process.env };

let apps;
if (serve) {
  console.log("Building the frontend…");
  const build = spawnSync(join(root, "node_modules/.bin/vite"), ["build", "--logLevel", "warn"], { cwd: root, env, stdio: "inherit" });
  if (build.status !== 0) {
    stop(build.status ?? 1);
    await new Promise(() => {});
  }
  console.log(`Open http://localhost:${port}\n`);
  apps = spawn(join(root, "node_modules/.bin/tsx"), ["server/main.ts"], {
    cwd: root,
    env: { ...env, NODE_ENV: "production" },
    stdio: "inherit",
  });
} else {
  apps = spawn("npm", ["run", "--silent", "dev:apps"], { cwd: root, env, stdio: "inherit" });
}
children.push(apps);
apps.on("exit", (code) => stop(code ?? 0));
