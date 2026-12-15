// What this page knows of the deployment: whether it shows the DebugPanel and keeps the
// message log it reads, and which docs the DebugPanel links. web/main.tsx sets both from
// /api/apps before any app renders. The panel is off until then.
let debug = false;
let docs = "https://docs.soniox.com";

export function setShowcaseDebug(on: boolean): void {
  debug = on;
}

export function showcaseDebug(): boolean {
  return debug;
}

/** The docs' address, without a trailing slash. */
export function setDocsUrl(url: string): void {
  docs = url;
}

export const docsUrl = (): string => docs;

/** The path of the app this page shows, or "" on the launcher. */
export const currentApp = (): string => location.pathname.split("/")[1] ?? "";
