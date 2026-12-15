// The bar at the bottom of every page: the Soniox logo, what this site is, the
// current app's hints and controls (AppHeader puts them in its slot), a home
// button, the app picker and the DebugPanel's button (local and dev only).
// Black and full width, below the app, never over it.
import { ChevronUp, House, LayoutGrid } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import wordmark from "../shared/assets/soniox-wordmark-white.svg";
import { setBarDebugSlot, setBarSlot } from "../shared/react/index.tsx";
import { type AppEntry, AppIcon } from "./apps.tsx";

type Props = {
  /** The apps this deployment has, as /api/apps lists them. */
  apps: AppEntry[];
  current: AppEntry | null;
  unavailable: Record<string, string>;
};

export function Bar({ apps, current, unavailable }: Props) {
  return (
    <footer className="sx-bar">
      <a className="sx-bar-logo" href="https://soniox.com" target="_blank" rel="noreferrer" title="soniox.com">
        <img src={wordmark} alt="Soniox" />
      </a>
      <p className="sx-bar-note">
        This site is a demo of{" "}
        <a href="https://soniox.com/omnio" target="_blank" rel="noreferrer">
          Soniox Omnio
        </a>
        . The companies in it are not real.
      </p>
      <div className="sx-bar-slot" ref={setBarSlot} />
      <nav className="sx-bar-nav" aria-label="Apps">
        <a className="sx-bar-home" href="/" title="All apps" aria-label="All apps" aria-current={current ? undefined : "page"}>
          <House aria-hidden />
        </a>
        <AppPicker apps={apps} current={current} unavailable={unavailable} />
        <div className="sx-bar-debug" ref={setBarDebugSlot} />
      </nav>
    </footer>
  );
}

/** The current app, opening the list of all apps above the bar. Picking one loads it, which starts it over. */
/** How long the list and the overlay take to go: they stay on the page meanwhile (as in shared.css). */
const CLOSE_MS = 140;

function AppPicker({ apps, current, unavailable }: Props) {
  const [open, setOpen] = useState(false);
  /** On the page: while open, and while it animates away after. */
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setShown(true);
      return;
    }
    const timer = setTimeout(() => setShown(false), CLOSE_MS);
    return () => clearTimeout(timer);
  }, [open]);
  const leaving = !open ? " is-leaving" : "";
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const listed = apps.filter((app) => app.visible || app.path === current?.path);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <>
      {/* While the list is open, the app dims behind it; a click there closes the list, and reaches nothing else. */}
      {(open || shown) && <div className={`sx-picker-overlay${leaving}`} aria-hidden />}
      <div className="sx-picker" ref={box}>
        <button type="button" className="sx-picker-button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {current ? (
            <AppIcon path={current.path} />
          ) : (
            <span className="sx-app-icon" aria-hidden>
              <LayoutGrid />
            </span>
          )}
          <span>{current?.title ?? "Choose an app"}</span>
          <ChevronUp aria-hidden />
        </button>
        {(open || shown) && (
          <ul className={`sx-picker-menu${leaving}`} id={id} aria-label="All apps" inert={!open}>
            {listed.map((app, i) => {
              const reason = unavailable[app.path];
              const inner = (
                <>
                  <AppIcon path={app.path} size={36} />
                  <span>
                    <strong>{app.title}</strong>
                    <small>{reason ? reason.replaceAll("`", "") : app.tooltip}</small>
                  </span>
                </>
              );
              return (
                <li key={app.path}>
                  {reason ? (
                    <div className="sx-picker-item" aria-disabled="true" title={reason.replaceAll("`", "")}>
                      {inner}
                    </div>
                  ) : (
                    <a className="sx-picker-item" href={`/${app.path}/`} title={app.tooltip} aria-current={app.path === current?.path ? "page" : undefined}>
                      {inner}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
