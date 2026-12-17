// What this page knows of the deployment: which docs the DebugPanel links. web/main.tsx
// sets it from /api/apps before any app renders.
let docs = "https://docs.soniox.com";

/** The docs' address, without a trailing slash. */
export function setDocsUrl(url: string): void {
  docs = url;
}

export const docsUrl = (): string => docs;

/** The path of the app this page shows, or "" on the launcher. */
export const currentApp = (): string => location.pathname.split("/")[1] ?? "";
