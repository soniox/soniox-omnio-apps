// The notice soniox.com shows: where usage events are sent, visitors who are likely in Europe
// are told so once, until they dismiss it.
import { useEffect, useState } from "react";
import { analyticsOn } from "../shared/react/analytics.ts";

const DISMISSED = "soniox_local_consent";

const EUROPEAN_LANGUAGES = ["de", "it", "nl", "pl", "pt", "sv", "da", "no", "fi", "hu", "cs", "sk", "hr", "bg", "ro", "et", "lv", "lt", "sl", "mt", "el"];

/** By the time zone, or the browser's language (but Spanish and French, spoken widely elsewhere). */
function likelyEuropean(): boolean {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone.startsWith("Europe/")) return true;
  return EUROPEAN_LANGUAGES.includes(navigator.language.slice(0, 2));
}

const dismissed = () => document.cookie.split("; ").some((c) => c.startsWith(`${DISMISSED}=`));

export function CookieNotice() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    void analyticsOn().then((on) => setShown(on && likelyEuropean() && !dismissed()));
  }, []);
  if (!shown) return null;

  const dismiss = () => {
    document.cookie = `${DISMISSED}=true; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
    setShown(false);
  };
  return (
    <div className="cookie-notice" role="region" aria-label="Cookies">
      <p>
        This website uses cookies to improve user experience and marketing. By browsing, you agree to our{" "}
        <a href="https://soniox.com/policies/privacy-policy" target="_blank" rel="noreferrer">
          privacy policy
        </a>
        .
      </p>
      <button type="button" onClick={dismiss}>
        Got it
      </button>
    </div>
  );
}
