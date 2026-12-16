// The showcase's React helpers around the Soniox SDK. Apps run the conversation with
// useConversation and useConversationAppState from @soniox/react; this module adds what
// doesn't belong in an SDK: the DebugPanel, the common header, fetching a grant and
// reading its showcase extras (and who runs a tool), the visitor's microphone settings,
// whether this deployment shows the DebugPanel, and the loader.
import "./shared.css";

export { OmnioDebugPanel as DebugPanel, type OmnioTarget } from "./debug-panel.tsx";
export { AppHeader, setBarDebugSlot, setBarSlot } from "./header.tsx";
export { DesktopOnly } from "./desktop-only.tsx";
export { ShowcaseLoader } from "./loader.tsx";
export { setDocsUrl, setShowcaseDebug, showcaseDebug } from "./showcase-env.ts";
export { fetchGrant, resumeFields, showcaseGrant, showcaseMicrophone, showcaseOptions, toolRunBy } from "./grant.ts";
export { exportTranscript } from "./recording.ts";
export { trackGoal, trackProgress, useConversationTracking } from "./analytics.ts";
export type { InteractionGrant } from "../protocol.ts";
