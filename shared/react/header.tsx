// What every app shows of itself in the showcase's bar at the bottom of the page
// (web/bar.tsx): its hints and its own controls.
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

// Elements in the bottom bar that the page fills through portals. The bar
// (web/bar.tsx) sets them when it mounts.
function barElement() {
  let element: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  const set = (next: HTMLElement | null): void => {
    if (next === element) return;
    element = next;
    for (const listener of listeners) listener();
  };
  const use = (): HTMLElement | null =>
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      () => element,
    );
  return [set, use] as const;
}

const [setSlot, useBarSlot] = barElement();
const [setDebugSlot, useDebugSlot] = barElement();

/** For the bar: the element AppHeader puts the app's hints and controls into, or null. */
export const setBarSlot = setSlot;
/** For the bar: the element, right of the app picker, the DebugPanel puts its button into, or null. */
export const setBarDebugSlot = setDebugSlot;
/** For the DebugPanel: where its button goes in the bar, or null without a bar. */
export const useBarDebugSlot = useDebugSlot;

/**
 * What an app shows in the showcase's bar at the bottom of the page, which every
 * page has: `hints`, short suggestions for a first-time visitor of what to say or
 * do, as pills; and `children`, the app's own controls (not a reset: a reload of
 * the page starts every app over). `title` names the browser tab.
 */
export function AppHeader({ title, hints, children }: { title: string; hints?: string[]; children?: ReactNode }) {
  const slot = useBarSlot();
  useEffect(() => {
    document.title = `${title} · Soniox Omnio`;
  }, [title]);
  return (
    slot &&
    createPortal(
      <>
        {hints && hints.length > 0 ? <HeaderHints hints={hints} /> : <span className="sx-hints" />}
        {children && <div className="sx-bar-actions">{children}</div>}
      </>,
      slot,
    )
  );
}

/**
 * The hints in the bar: all of them side by side when they fit, otherwise
 * one at a time, taking turns. They are things to try, not buttons.
 */
function HeaderHints({ hints }: { hints: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const all = useRef<HTMLUListElement>(null);
  const [fits, setFits] = useState(true);
  const [at, setAt] = useState(0);
  const key = hints.join("\n");

  // An invisible copy of the whole row tells whether it fits in the space there is.
  useEffect(() => {
    const check = () => setFits((all.current?.offsetWidth ?? 0) <= (box.current?.clientWidth ?? 0));
    check();
    const observer = new ResizeObserver(check);
    if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
  }, [key]);

  useEffect(() => {
    setAt(0);
    if (fits || hints.length < 2) return;
    const timer = setInterval(() => setAt((i) => (i + 1) % hints.length), 6000);
    return () => clearInterval(timer);
  }, [fits, key, hints.length]);

  const shown = fits ? hints : [hints[at % hints.length]];
  return (
    <div className="sx-hints" ref={box}>
      <ul className="sx-hints-row" aria-label="Things to try">
        {shown.map((text) => (
          <li key={text} className="sx-hint" title={text}>
            {text}
          </li>
        ))}
      </ul>
      <ul className="sx-hints-row sx-hints-measure" ref={all} aria-hidden="true">
        {hints.map((text) => (
          <li key={text} className="sx-hint">
            {text}
          </li>
        ))}
      </ul>
    </div>
  );
}
