# Soniox Omnio showcase

Demo apps built with [Soniox Omnio](https://soniox.com/omnio), showing how it fits the use cases of various industries. The companies in them are not real.

## The apps

| Application | Main surfaces | Path |
|---|---|---|
| Air travel (Soniox Air: book, manage, support line) | Book / Manage / Support call | [airlines](apps/airlines) |
| Insurance (claims line) | New claim (3-step form) / Claim status | [insurance](apps/insurance) |
| Simple garage (smart glasses, four faults to fix) | 3D garage / Glasses HUD | [simple-garage](apps/simple-garage) |
| Car dealer (used-car sales call) | Call / Car gallery / Offer | [car-dealer](apps/car-dealer) |
| Internet support by phone (8 kHz, voice only, callback) | Softphone | [phone-support](apps/phone-support) |
| McSoniox drive-thru (voice ordering, tap to pay) | Order screen | [food-order](apps/food-order) |

### Features

| Path | Focus | Events | Typing | Screen | Always on | Resume | Actions | Recog&shy;nition |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| [airlines](apps/airlines) | ✅ | ✅ | ✅ | ✅ | ➖ | ✅ | 🟡 | ✅ |
| [insurance](apps/insurance) | ✅ | ➖ | ✅ | ✅ | ➖ | ➖ | ➖ | ✅ |
| [simple-garage](apps/simple-garage) | ✅ | ✅ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ |
| [car-dealer](apps/car-dealer) | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ➖ | ✅ |
| [phone-support](apps/phone-support) | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ➖ | ➖ |
| [food-order](apps/food-order) | ➖ | ➖ | ➖ | ✅ | ➖ | ➖ | ➖ | ✅ |

✅ demonstrates it · 🟡 in part · 🚧 planned · ➖ doesn't

- **Focus**: the agent knows what the person is pointing at or has selected.
- **Events**: the app reports system events to the agent.
- **Typing**: the person can type instead of speaking.
- **Screen**: the agent can read what is on screen.
- **Always on**: no call button or greeting; the agent stays silent on what the person does, and decides which system events to say aloud.
- **Resume**: the app continues an ended interaction in a new one.
- **Actions**: every tool result and event lists the actions possible right now, with their arguments, and why the others aren't (like HATEOAS). The rules stay in code, not in the agent's instructions.
- **Recognition**: the app passes recognition context, telling Omnio which words to expect.

## Running

All apps are bundled into a single super-app, which you launch with one command. Open http://localhost:5173 for the launcher screen.

```bash
npm install
npm run dev
```

`npm run dev` starts the Node backend (port 8787, override with `PORT`) and the Vite frontend with hot reload (port 5173, override with `WEB_PORT`), and stops both when you stop it (Ctrl+C).

To run without live reload, on one port: `npm run serve`. It builds the frontend once, then the backend serves the page, the API and the WebSockets at http://localhost:8787, so forwarding that one port is enough to use it from another machine. After a code change, stop it and run it again.

To serve everything from one port as a deployment would: `npm run build && npm start`, then open http://localhost:8787.

`npm run typecheck` type-checks the backend, the frontend and all apps.

### Dependencies
- Node 22.13 or newer. On a Nix machine, `nix-shell` in the repo root provides it.
- Copy `.env.example` to `.env` and fill in your `SONIOX_API_KEY`
- Optional: `SONIOX_OMNIO_MODEL` (default: the first model the API lists) and `SONIOX_VOICE` (default: `Emma`).
- Optional: `SHOWCASE_ENV`, where this runs: `local`, `dev` or `prod` (default: `local`). Set it to `prod` on a public deployment. The DebugPanel and the message log it reads are only on in `local` and `dev`.
- Optional: `DOCS_URL`, the docs the DebugPanel links (default: `https://docs.soniox.com`).
- Optional: `POSTHOG_KEY` and `POSTHOG_HOST`, a PostHog project API key and its address (default: `https://us.i.posthog.com`). With a key, the browser sends usage events: an app opened, an interaction started and ended (with its duration), a tool call and a failed one, and an app's goal reached; each but the first with its interaction's id ([shared/react/analytics.ts](shared/react/analytics.ts)). Without one, nothing is sent and PostHog's library is never loaded.

### The Soniox JS SDK

The apps talk to Omnio through the official Soniox JS SDK, installed from npm: `@soniox/react` and `@soniox/client` in the browser, `@soniox/node` on the backend.

### Layout

Each app is a folder in [apps](apps), listed in [apps.json](apps.json): a Fastify plugin in `server/index.ts`, mounted at `/api/<path>`, and a React component in `web/index.tsx`, rendered at `/<path>/`. Apps that stand in for a business's systems keep their data in a SQLite file in their folder, one sandbox per visitor; a page reload starts a new one. [shared](shared) holds what the apps have in common: the helpers over the SDK, the DebugPanel and the bar along the bottom.
