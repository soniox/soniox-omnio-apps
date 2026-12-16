// Pieces of the DebugPanel that don't depend on how the conversation runs: the
// Settings, Recognition and State tabs, and small helpers.
import { ArrowUpRight, Check, Copy, ListFilter, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type DocLink, docHref } from "./docs.ts";
import { currentApp } from "./showcase-env.ts";
import type { InteractionRecognitionContext } from "@soniox/client";
import type { AudioChoice, AudioSettings, OmnioOptions } from "../protocol.ts";

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function clock(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

export function pretty(json: string) {
  try {
    const value = JSON.parse(json);
    // A result that wraps one multi-line text (XML, say) reads better as that text.
    const [only, ...rest] = typeof value === "object" && value !== null ? Object.entries(value) : [];
    if (only && !rest.length && typeof only[1] === "string" && only[1].includes("\n")) return `${only[0]}:\n${only[1]}`;
    return JSON.stringify(value, null, 2);
  } catch {
    return json;
  }
}

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

/** A text on lines of its own, colored if it is JSON. */
export function Json({ text }: { text: string }) {
  let json = true;
  try {
    JSON.parse(text);
  } catch {
    json = false;
  }
  if (!json) return <pre>{text}</pre>;
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(JSON_TOKEN)) {
    const [whole, string, colon] = match;
    const token = colon ? string! : whole;
    parts.push(text.slice(end, match.index), <span key={match.index} className={colon ? "is-key" : string ? "is-string" : "is-value"}>{token}</span>);
    end = match.index + token.length;
  }
  return (
    <pre className="sx-json">
      {parts}
      {text.slice(end)}
    </pre>
  );
}

/** An entry of one line that opens to its payloads, which are colored only then: there can be thousands. */
export function Fold({ summary, payloads, open: opened = false }: { summary: ReactNode; payloads: { label?: string; json: string }[]; open?: boolean }) {
  const [open, setOpen] = useState(opened);
  useEffect(() => {
    if (opened) setOpen(true);
  }, [opened]);
  return (
    <details className="sx-debug-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="sx-debug-meta">{summary}</summary>
      {payloads.map(({ label, json }, i) => (
        <div key={i}>
          {label && <span>{label}</span>}
          {open ? <Json text={pretty(json)} /> : <pre>{pretty(json)}</pre>}
        </div>
      ))}
    </details>
  );
}

const WIDTH_KEY = "sx-debug-width";

/** The panel's left edge, which drags to set its width, kept in this browser. Double-click: the width it had at first. */
export function ResizeEdge() {
  const [width, setWidth] = useState<number | null>(() => {
    try {
      return Number(localStorage.getItem(WIDTH_KEY)) || null;
    } catch {
      return null;
    }
  });
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    if (width === null) style.removeProperty("--sx-debug-w");
    else style.setProperty("--sx-debug-w", `min(${width}px, 100%)`);
    try {
      if (width === null) localStorage.removeItem(WIDTH_KEY);
      else localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      // Storage blocked: the width lasts until the page is reloaded.
    }
  }, [width]);
  // The app keeps some room.
  const resize = (to: number) => setWidth(Math.round(Math.max(340, Math.min(to, window.innerWidth - 320))));
  const current = (edge: HTMLElement) => edge.parentElement!.offsetWidth;
  return (
    <div
      className="sx-debug-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      title="Drag to resize"
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && resize(window.innerWidth - e.clientX)}
      onDoubleClick={() => setWidth(null)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") resize(current(e.currentTarget) + 20);
        else if (e.key === "ArrowRight") resize(current(e.currentTarget) - 20);
      }}
    />
  );
}

export const RUN_BY = {
  function: "run in browser",
  webhook: "webhook to backend",
  mcp: "MCP server",
  backend: "run by backend",
  unknown: "run by Soniox",
} as const;

/** Copies a text, and tells how it went for a moment. */
export function CopyButton({ what, text, disabled }: { what: string; text: () => string; disabled?: boolean }) {
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!outcome) return;
    const timer = setTimeout(() => setOutcome(null), 1500);
    return () => clearTimeout(timer);
  }, [outcome]);
  const name = outcome === "copied" ? "Copied" : outcome === "failed" ? "The browser refused to copy" : `Copy ${what}`;
  return (
    <button
      type="button"
      className="sx-debug-icon"
      title={name}
      aria-label={name}
      disabled={disabled}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text());
          setOutcome("copied");
        } catch {
          setOutcome("failed");
        }
      }}
    >
      {outcome === "copied" ? <Check aria-hidden /> : outcome === "failed" ? <X aria-hidden /> : <Copy aria-hidden />}
    </button>
  );
}

/** What a tab's filter hides, kept in this browser. */
export function useHidden(tab: string, initial: string[]): [string[], (hidden: string[]) => void] {
  const key = `sx-debug-hidden-${tab}`;
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(key) ?? "null");
      return Array.isArray(kept) ? kept : initial;
    } catch {
      return initial;
    }
  });
  return [
    hidden,
    (next) => {
      setHidden(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage blocked: the choice lasts until the page is reloaded.
      }
    },
  ];
}

/** Picks which entries a list shows, by type. */
export function Filter({ options, hidden, onChange }: { options: { id: string; label: string; count: number }[]; hidden: string[]; onChange: (hidden: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const hiding = options.reduce((n, o) => n + (hidden.includes(o.id) ? o.count : 0), 0);
  return (
    <div className="sx-debug-filter" ref={box}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ListFilter aria-hidden />
        Filter{hiding > 0 && ` · ${hiding} hidden`}
      </button>
      {open && (
        <div className="sx-debug-filter-menu">
          {options.map(({ id, label, count }) => (
            <label key={id}>
              <input type="checkbox" checked={!hidden.includes(id)} onChange={(e) => onChange(e.target.checked ? hidden.filter((h) => h !== id) : [...hidden, id])} />
              <span>{label}</span>
              <small>{count}</small>
            </label>
          ))}
          <div>
            <button type="button" disabled={!options.some((o) => hidden.includes(o.id))} onClick={() => onChange([])}>
              Show all
            </button>
            <button type="button" disabled={options.every((o) => hidden.includes(o.id))} onClick={() => onChange([...new Set([...hidden, ...options.map((o) => o.id)])])}>
              Hide all
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Links to the API reference of a message. */
export function Docs({ links }: { links: DocLink[] }) {
  return links.map((link) => (
    <a key={link.path} className="sx-debug-link" href={docHref(link)} target="_blank" rel="noopener" title={`${link.label} in the API reference`}>
      {link.label}
      <ArrowUpRight aria-hidden />
    </a>
  ));
}

function readCookie(name: string): string {
  const found = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : "";
}

export function writeCookie(name: string, value: string) {
  document.cookie = value
    ? `${name}=${encodeURIComponent(value)}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`
    : `${name}=; path=/; max-age=0; samesite=lax`;
}

type AudioToggle = keyof AudioSettings;

/** The Microphone group's toggles, in display order, with what each one does. */
const AUDIO_TOGGLES: { key: AudioToggle; label: string; title: string }[] = [
  {
    key: "echo_cancellation",
    label: "Echo cancellation",
    title: "The browser's echo cancellation: it keeps the agent from hearing itself over the speakers.",
  },
  {
    key: "noise_suppression",
    label: "Noise suppression",
    title: "The browser's noise suppression: it strips steady background noise before the audio is sent.",
  },
  {
    key: "auto_gain_control",
    label: "Auto gain",
    title: "The browser's automatic gain: it keeps a quiet or distant microphone audible.",
  },
];

/**
 * Where the panel's choices are kept: the cookies `showcase_<name>`, which the shared backend
 * code reads.
 */
let cookiePrefix = "showcase_";

/** The Microphone group: the browser's processing, for the next conversation. Omnio's own voice isolation is a separate setting. */
function AudioSettingsGroup() {
  const [audio, setAudio] = useState<AudioChoice | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    fetch("/api/_showcase/audio")
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data?.message ?? `Request failed (${r.status})`);
        setAudio(data as AudioChoice);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  // A cookie holds a choice only where it differs from the default, so the rest follow the
  // defaults. Switching one setting never changes another.
  const choose = (key: AudioToggle, value: boolean) => {
    if (!audio) return;
    writeCookie(`${cookiePrefix}${key}`, value === audio.defaults[key] ? "" : value ? "on" : "off");
    load();
  };

  if (error) return <p className="sx-debug-empty">Could not load the audio settings: {error}</p>;
  if (!audio) return null;
  return (
    <fieldset className="sx-debug-toggles">
      <legend>Microphone (browser processing)</legend>
      {AUDIO_TOGGLES.map((t) => (
        <label key={t.key} title={t.title}>
          <input type="checkbox" checked={audio.settings[t.key]} onChange={(e) => choose(t.key, e.target.checked)} />
          {t.label}
          {audio.settings[t.key] !== audio.defaults[t.key] && <em> (changed)</em>}
        </label>
      ))}
    </fieldset>
  );
}

/** The speeds the Settings tab offers: the API's range, 0.7 to 1.3. */
const SPEEDS = ["0.7", "0.8", "0.9", "1.0", "1.1", "1.2", "1.3"];

/** What Omnio's voice isolation picker says, beside the browser's Microphone group. */
const OMNIO_ISOLATION_TITLE =
  "Omnio's built-in voice isolation (the API's voice_isolation_enabled): on the Soniox server, it removes background noise and other people's voices from the user's audio. It is not the browser's noise suppression, which the Microphone group below sets. A resumed conversation keeps the voice isolation it started with.";

/**
 * The Settings tab: pick the model, the voice, the speed and the audio settings for the
 * next conversation, and see everything the current one runs on. The choice is
 * kept in cookies, which the shared backend code reads when an app creates an
 * interaction or opens the microphone: the voice for this app, the rest for every app.
 */
export function Settings({ details }: { details: Record<string, string> }) {
  const [options, setOptions] = useState<OmnioOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const [voice, setVoice] = useState("");
  const [speed, setSpeed] = useState("");
  const [isolation, setIsolation] = useState("");

  useEffect(() => {
    fetch("/api/_showcase/options")
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data?.message ?? `Request failed (${r.status})`);
        return data as OmnioOptions;
      })
      .then((o) => {
        setOptions(o);
        setModel(readCookie(`${cookiePrefix}model`));
        setVoice(readCookie(`${cookiePrefix}voice_${currentApp()}`));
        setSpeed(readCookie(`${cookiePrefix}speed`));
        setIsolation(readCookie(`${cookiePrefix}voice_isolation`));
      })
      .catch((e) => setError(e.message));
  }, []);

  const choose = (what: "model" | "voice" | "speed" | "voice_isolation", value: string) => {
    if (!options) return;
    writeCookie(`${cookiePrefix}${what}${what === "voice" ? `_${currentApp()}` : ""}`, value);
    ({ model: setModel, voice: setVoice, speed: setSpeed, voice_isolation: setIsolation })[what](value);
  };

  const voices = (options?.models.find((m) => m.id === (model || options.default_model)) ?? options?.models[0])?.voices ?? [];
  // What the conversation runs on, less what the settings above already say.
  const above: Record<string, string | undefined> = {
    Model: model || options?.default_model,
    Voice: voice,
    Speed: speed ? String(Number(speed)) : "the model's default",
    "Omnio voice isolation": isolation || "the model's default",
  };
  // The browser's processing matters where it isn't what was asked, which the value then tells.
  const rows = Object.entries(details).filter(([label, value]) => value !== above[label] && !(label.startsWith("mic.") && /^(true|false)$/.test(value)));
  const modelLabel = "Model";

  return (
    <div className="sx-debug-settings">
      {error && <p className="sx-debug-empty">Could not load the options: {error}</p>}
      {options && (
        <>
          <label>
            <span>{modelLabel}</span>
            <select value={model} onChange={(e) => choose("model", e.target.value)}>
              <option value="">Default ({options.default_model})</option>
              {options.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name === m.id ? m.id : `${m.id} — ${m.name}`}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Voice</span>
            <select value={voice} onChange={(e) => choose("voice", e.target.value)}>
              <option value="">Default (the app's, else {options.default_voice})</option>
              {voice && !voices.some((v) => v.id === voice) && <option value={voice}>{voice}</option>}
              {voices.map((v) => (
                <option key={v.id} value={v.id} title={v.description}>
                  {v.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Speed</span>
            <select value={speed} onChange={(e) => choose("speed", e.target.value)}>
              <option value="">Default ({options.default_speed ?? "the model's"})</option>
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
            <label title={OMNIO_ISOLATION_TITLE}>
              <span>Omnio voice isolation</span>
              <select value={isolation} onChange={(e) => choose("voice_isolation", e.target.value)}>
                <option value="">Default (the model's)</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </label>
          <AudioSettingsGroup />
          <p className="sx-debug-note">
            Changes apply to the next conversation. The voice applies to this app only. A resumed
            conversation keeps the model, voice and Omnio voice isolation it started with.
          </p>
        </>
      )}
      {rows.length > 0 && <h3>This conversation</h3>}
      {rows.length > 0 && (
        <dl className="sx-debug-details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** The Recognition tab: the recognition context of the current conversation. */
export function Recognition({ context, started }: { context: InteractionRecognitionContext | null | undefined; started: boolean }) {
  if (!started) return <p className="sx-debug-empty">Nothing yet. Start a conversation.</p>;
  if (context === undefined) return <p className="sx-debug-empty">The backend didn't report this conversation's recognition context.</p>;
  // A resumed conversation's context comes from the API, which has null for an unused section.
  const general = context?.general ?? [];
  const text = context?.text ?? "";
  const terms = context?.terms ?? [];
  if (!general.length && !text && !terms.length) {
    return <p className="sx-debug-empty">This conversation has no recognition context.</p>;
  }
  return (
    <div className="sx-debug-recognition">
      <p className="sx-debug-note">
        <Docs links={[{ label: "About recognition context", path: "/omnio/recognition-context" }]} />
      </p>
      {general.length > 0 && (
        <>
          <h3>General</h3>
          <dl className="sx-debug-details">
            {general.map(({ key, value }, i) => (
              <div key={i}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {text && (
        <>
          <h3>Text</h3>
          <pre>{text}</pre>
        </>
      )}
      {terms.length > 0 && (
        <>
          <h3>Terms ({terms.length})</h3>
          <ul className="sx-debug-terms">
            {terms.map((term, i) => (
              <li key={i}>{term}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The app's state as one JSON object, by name: what is JSON as it is, the rest as text, and what was cleared as null. */
export function stateText(rows: readonly { name: string; content: string | null }[]): string {
  const value = (content: string | null): unknown => {
    try {
      return content === null ? null : JSON.parse(content);
    } catch {
      return content;
    }
  };
  return `${JSON.stringify(Object.fromEntries(rows.map(({ name, content }) => [name, value(content)])), null, 2)}\n`;
}

/**
 * The State tab: the app's state by name, and whether Omnio has it. `focused`: the name a
 * link led to. `updates`: how many messages of the log are about a name; `onUpdates` shows them.
 */
export function AppStateRows({
  rows,
  live,
  focused,
  updates,
  onUpdates,
}: {
  rows: readonly { name: string; content: string | null; status: string; reason?: string | undefined }[];
  live: boolean;
  focused: string | number | null;
  updates: (name: string) => number;
  onUpdates: (tab: "raw" | "timeline", name: string) => void;
}) {
  return (
    <div className="sx-debug-recognition">
      {!rows.length && <p className="sx-debug-empty">This app has set no state.</p>}
      {rows.map(({ name, content, status, reason }) => {
        const n = updates(name);
        return (
          <details key={name} open className={`sx-debug-state-name${name === focused ? " is-focused" : ""}`} data-state-name={name} tabIndex={-1}>
            <summary>
              <h3>
                {name}
                {content === null ? " (cleared)" : ""}
                {live && status === "unsent" ? " (not sent yet)" : ""}
                {live && status === "rejected" ? ` (rejected: ${reason})` : ""}
              </h3>
              {n > 0 && (
                <>
                  <button type="button" className="sx-debug-link" title={`The messages about ${name}`} onClick={() => onUpdates("raw", name)}>
                    {n === 1 ? "1 message" : `${n} messages`}
                  </button>
                  <button type="button" className="sx-debug-link" title={`The messages about ${name}, on the timeline`} onClick={() => onUpdates("timeline", name)}>
                    Timeline
                  </button>
                </>
              )}
              {content !== null && <CopyButton what={name} text={() => pretty(content)} />}
            </summary>
            {content !== null && <Json text={pretty(content)} />}
          </details>
        );
      })}
    </div>
  );
}
