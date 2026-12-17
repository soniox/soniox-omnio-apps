// `npm run dev`: one command for the whole showcase: the backend and the frontend, with live
// reload. Settings come from the environment and `.env` (see `.env.example`), not from flags.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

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

const env = { ...process.env, PATH: `${join(root, "node_modules/.bin")}${delimiter}${process.env.PATH}` };

const apps = spawn("concurrently", ["-k", "-n", "server,web", "-c", "blue,gray", "tsx watch --include apps.json server/main.ts", "vite"], {
  cwd: root,
  env,
  stdio: "inherit",
});
children.push(apps);
apps.on("exit", (code) => stop(code ?? 0));
