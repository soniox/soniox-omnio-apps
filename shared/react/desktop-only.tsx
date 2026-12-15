// For an app that needs a big screen (a fixed-size display, a 3D view steered
// with mouse and keys): on a phone it shows a notice instead of the app, so the
// app never starts there (no microphone prompt), and a way back to all apps.
import { Monitor } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";
import { AppHeader } from "./header.tsx";

/** A phone: narrow, or held sideways (short, with a touch screen). */
const PHONE = "(max-width: 767px), (max-height: 500px) and (pointer: coarse)";

function usePhone(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(PHONE);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

/**
 * The app (`children`) on a desktop; on a phone, "Please open this app on desktop"
 * and a button back to the launcher. `title` names the browser tab meanwhile.
 */
export function DesktopOnly({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const phone = usePhone();
  if (!phone) return children;
  return (
    <main className="sx-desktop-only">
      <AppHeader title={title} />
      <div className="sx-desktop-only-icon">
        <Monitor aria-hidden />
      </div>
      <h1>Please open this app on desktop</h1>
      <p>It is made for a bigger screen, with a mouse and keyboard.</p>
      <a className="sx-desktop-only-back" href="/">
        Back to all apps
      </a>
    </main>
  );
}
