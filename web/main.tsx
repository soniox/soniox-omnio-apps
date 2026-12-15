// The one frontend. "/" is the launcher; "/<path>/..." renders the app whose
// `apps/<path>/web/index.tsx` default-exports a React component. Every page has
// the bar at the bottom (bar.tsx), and every page load starts over: nothing an app
// kept, in this browser or on the backend, outlives a reload, but for what it
// keeps in localStorage on purpose, for the visitor (keys `sx-keep...`: saved games), and
// the usage analytics' own (keys `ph_...`), which tell a returning visitor.
import {
  type ComponentType,
  lazy,
  type ReactNode,
  StrictMode,
  Suspense,
  useEffect,
  useMemo,
} from "react";
import { createRoot } from "react-dom/client";
import { setDocsUrl, setShowcaseDebug, ShowcaseLoader } from "../shared/react/index.tsx";
import { startAnalytics, trackAppOpened } from "../shared/react/analytics.ts";
import finished from "../apps.json";
import { type AppEntry, AppCard } from "./apps.tsx";
import { Bar } from "./bar.tsx";
import { CookieNotice } from "./cookie-notice.tsx";
import "./launcher.css";

// The apps' frontends, each loaded when it is opened.
const frontends = import.meta.glob<{ default: ComponentType }>([
  "../apps/*/web/index.tsx",
]);

type Status = {
  /** The apps. */
  apps: AppEntry[];
  /** The DebugPanel and its message log: on the local and dev deployments only. */
  debug: boolean;
  /** The docs the DebugPanel links. */
  docs_url?: string;
  /** Where usage events go, or null: none. */
  analytics: { key: string; host: string } | null;
  /** Why an app can't run the way the showcase was started, by path. */
  unavailable: Record<string, string>;
};

/** How the showcase was started, which apps can't run that way, and whether to debug. */
async function loadStatus(): Promise<Status> {
  try {
    const d = (await (await fetch("/api/apps")).json()) as {
      debug?: boolean;
      docs_url?: string;
      analytics?: { key: string; host: string } | null;
      apps: (AppEntry & { unavailable: string | null })[];
    };
    return {
      apps: d.apps,
      debug: d.debug === true,
      docs_url: d.docs_url,
      analytics: d.analytics ?? null,
      unavailable: Object.fromEntries(
        d.apps.flatMap((a) => (a.unavailable ? [[a.path, a.unavailable]] : [])),
      ),
    };
  } catch {
    // Without the backend nothing runs anyway: show the finished apps.
    return {
      apps: finished.apps as AppEntry[],
      debug: false,
      analytics: null,
      unavailable: {},
    };
  }
}

/**
 * Start over: forget what apps kept in this browser (the DebugPanel's own
 * choices, the keys `sx-keep...` and the analytics' `ph_...` aside), and get a new visitor id from the backend, which deletes the
 * old one's sandbox in every app. Before any app renders, so none reads the old.
 */
async function startOver(): Promise<void> {
  try {
    sessionStorage.clear();
    for (const key of Object.keys(localStorage))
      if (!key.startsWith("sx-debug") && !key.startsWith("sx-keep") && !key.startsWith("ph_"))
        localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing kept there either.
  }
  await fetch("/api/_visitor/new", { method: "POST" }).catch(() => undefined);
}

function Launcher({ status }: { status: Status }) {
  const visible = status.apps.filter((app) => app.visible);
  const cards = (apps: AppEntry[]) => (
    <div className="launcher-grid">
      {apps.map((app) => (
        <AppCard
          key={app.path}
          app={app}
          unavailable={status.unavailable[app.path]}
        />
      ))}
    </div>
  );
  return (
    <main className="launcher">
      <header className="launcher-head">
        <h1>Soniox Omnio showcase</h1>
        <p>
          Try out the demo apps and explore various use cases of Soniox Omnio
          integration.
        </p>
      </header>
      {cards(visible)}
    </main>
  );
}

/** A page with nothing to run: no such app, no frontend, or one that can't run in this mode. */
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="launcher">
      <header className="launcher-head">
        <h1>{title}</h1>
        {children}
        <p>
          <a href="/">Back to all apps</a>
        </p>
      </header>
    </main>
  );
}

function Root({ status }: { status: Status }) {
  const segment = location.pathname.split("/")[1];
  const entry = segment
    ? (status.apps.find((a) => a.path === segment) ?? null)
    : null;
  const load = (
    frontends[`../apps/${segment}/web/index.tsx`]
  ) as (typeof frontends)[string] | undefined;
  const reason = status.unavailable[segment];
  const runs = Boolean(entry && load && !reason);

  // The launcher and the notices are dark, like the Omnio page; the apps have their own look.
  useEffect(() => {
    document.body.classList.toggle("sx-dark", !runs);
    if (!runs) document.title = "Omnio showcase · Soniox";
  }, [runs]);
  // Every page load is one app opened: the picker loads the next app's page.
  useEffect(() => {
    if (runs) trackAppOpened();
  }, [runs]);

  let page;
  if (!segment) page = <Launcher status={status} />;
  else if (!entry)
    page = (
      <Notice title="Not found">
        <p>There is no app at /{segment}.</p>
      </Notice>
    );
  else if (!load)
    page = (
      <Notice title="Not found">
        <p>
          {entry.title} has no frontend yet (apps/{segment}/web/index.tsx).
        </p>
      </Notice>
    );
  else if (reason)
    page = (
      <Notice title={`${entry.title} can't run in this mode`}>
        <p>
          {reason
            .split("`")
            .map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}
        </p>
      </Notice>
    );
  else page = <AppFrame load={load} />;

  return (
    <>
      {page}
      <Bar
        apps={status.apps}
        current={entry}
        unavailable={status.unavailable}
      />
      <CookieNotice />
    </>
  );
}

function AppFrame({
  load,
}: {
  load: () => Promise<{ default: ComponentType }>;
}) {
  const App = useMemo(() => lazy(load), [load]);
  // The loader of index.html carries on while the app's code loads.
  return (
    <Suspense fallback={<ShowcaseLoader />}>
      <App />
    </Suspense>
  );
}

// A page restored from the back/forward cache would show a sandbox that a later page load deleted: load it again.
window.addEventListener("pageshow", (e) => e.persisted && location.reload());

void Promise.all([loadStatus(), startOver()]).then(([status]) => {
  setShowcaseDebug(status.debug);
  if (status.docs_url) setDocsUrl(status.docs_url);
  startAnalytics(status.analytics);
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Root status={status} />
    </StrictMode>,
  );
});
