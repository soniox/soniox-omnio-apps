// What the traveler's mouse is on: a flight option, a seat, a replacement flight.
// The agents read it as the `pointing_at` app state, so "this one" said while
// pointing means the thing under the mouse. Only things the agent can act on
// report it; leaving them, or the screen changing under the mouse, clears it.
import { createContext, useContext, useEffect, useRef } from "react";

/** Sets `pointing_at`: what the agent reads ("outbound option 2: SX104 …"), or null. */
export const PointingContext = createContext<(label: string | null) => void>(() => {});

/**
 * Hover handlers for a component's items: `{...point("seat 12A")}`. What the
 * component set is cleared when it unmounts (a new step, another tab), since
 * the mouse never "leaves" an element that disappears under it.
 */
export function usePointing() {
  const set = useContext(PointingContext);
  const mine = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (mine.current) {
        set(null);
      }
    },
    [set],
  );

  return (label: string | null) =>
    label
      ? {
          onMouseEnter: () => {
            mine.current = label;
            set(label);
          },
          onMouseLeave: () => {
            if (mine.current === label) {
              mine.current = null;
              set(null);
            }
          },
        }
      : {};
}
