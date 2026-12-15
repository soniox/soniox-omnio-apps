import { flushSync } from "react-dom";

/**
 * Apply a state update inside a view transition. Resolves once the new screen
 * is in the DOM, so a display tool can answer only after its card is shown.
 */
export function transition(update: () => void, shared?: { element: Element | null; name: string }): Promise<void> {
  if (!document.startViewTransition) {
    flushSync(update);

    return Promise.resolve();
  }
  const element = shared?.element;
  if (element instanceof HTMLElement && shared) {
    element.style.viewTransitionName = shared.name;
  }
  const t = document.startViewTransition(() => flushSync(update));
  t.finished.finally(() => {
    if (element instanceof HTMLElement) {
      element.style.viewTransitionName = "";
    }
  });

  return t.updateCallbackDone.catch(() => {});
}

export const OFFER_PHOTO = "offer-photo";
