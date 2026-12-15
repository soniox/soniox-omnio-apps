// The showcase's loader: the Soniox wordmark in white on black, in the middle of the
// app's area. index.html shows it from the first paint (and styles it, as `.sx-loader`),
// web/main.tsx while an app's code loads, and an app while it loads what it shows first.
import type { CSSProperties } from "react";
import wordmark from "../assets/soniox-wordmark-white.svg";

/**
 * The loader. Its fade-in and pulse keep time with the page load, not with when
 * this one mounted, so one loader taking over from another (index.html's, then
 * the app frame's, then an app's own) shows as one, without a blink.
 */
export function ShowcaseLoader() {
  const now = performance.now();
  const style = { animationDelay: `${150 - now}ms, ${550 - now}ms` } as CSSProperties;
  return (
    <div className="sx-loader" role="status" aria-label="Loading">
      <img src={wordmark} alt="" style={style} />
    </div>
  );
}
