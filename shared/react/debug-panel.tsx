// The DebugPanel of a conversation run by the Soniox SDK (useConversation): what goes
// on between the app and Omnio, and the exports.
import type { BrowserConversation, ConversationLogEntry } from "@soniox/client";
import { conversationPhase, type UseConversationReturn, useConversationAppStateView, useConversationLog } from "@soniox/react";
import { ArrowLeft, AudioLines, AudioWaveform, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, Settings as Gear, Wrench, X, ZoomIn, ZoomOut } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { trackDebugTab } from "./analytics.ts";
import { debugRows, type DebugRow, feedOf, type FeedItem } from "./debug-feed.ts";
import { type GroupedRow, groupRows } from "./debug-groups.ts";
import { lanesOf, type Mark, notesOf, placeBars, placeMarks, placeNotes } from "./debug-lanes.ts";
import { AppStateRows, clock, CopyButton, Docs, download, Filter, Fold, Json, pretty, Recognition, ResizeEdge, RUN_BY, Settings, stateText, useHidden } from "./debug-parts.tsx";
import { messageDoc, rowDocs } from "./docs.ts";
import { showcaseGrant } from "./grant.ts";
import { useBarDebugSlot } from "./header.tsx";
import { AudioView } from "./debug-audio.tsx";
import { conversationDetails, exportTranscript, Recorder } from "./recording.ts";
import { showcaseDebug } from "./showcase-env.ts";
import type { InteractionGrant } from "../protocol.ts";

/** A conversation: the return of `useConversation`, or its `BrowserConversation`. */
export type OmnioTarget = UseConversationReturn<InteractionGrant> | BrowserConversation;

function toInteraction(target: OmnioTarget): BrowserConversation {
  return "conversation" in target ? target.conversation : target;
}

// ── The Conversation tab ─────────────────────────────────────────────────────

/** What the Conversation tab's filter tells apart. */
const CATEGORIES = { user: "User", omnio: "Omnio", tool: "Tool calls", event: "Events", state: "State updates", session: "Session", error: "Errors" } as const;
type Category = keyof typeof CATEGORIES;

type View = {
  category: Category;
  label: string;
  /** What was said, in full; or else what a one-line row shows of its payloads. */
  text: string;
  /** A one-line row's payloads, shown when it is opened. Without any, the row is what was said. */
  payloads?: { label: string; json: string }[];
};

function viewOf(row: DebugRow): View {
  switch (row.kind) {
    case "status":
      return { category: "session", label: "Session", text: row.text };
    case "error":
      return {
        category: "error",
        label: `Error${row.source ? ` · ${row.source}` : ""}${row.terminal ? " · ended the interaction" : ""}`,
        text: row.text,
        ...(row.detail && { payloads: [{ label: "Raw", json: row.detail }] }),
      };
    case "state":
      return {
        category: "state",
        label: `State · ${row.name}${row.initial ? " · at the start" : ""}${row.content === null ? " · cleared" : ""}${row.refused ? ` · rejected (${row.refused})` : ""}`,
        text: row.content ?? "",
        payloads: row.content === null ? [] : [{ label: "Content", json: row.content }],
      };
    case "event_sent":
      return {
        category: "event",
        label: `Event · ${row.source}${row.allowInterruptingUser ? " · may interrupt user" : ""} · sent`,
        text: row.content,
        payloads: [{ label: "Content", json: row.content }],
      };
  }
  const item = row.item;
  switch (item.type) {
    case "user_input":
      return { category: "user", label: item.typed ? "User · typed" : row.stillSpeaking ? "User · still speaking" : "User · spoken", text: item.text };
    case "agent_output":
      return {
        category: "omnio",
        label: item.state === "cancelled" ? "Omnio · cancelled" : item.state === "speaking" ? "Omnio · speaking" : "Omnio",
        text: item.text || "…",
      };
    case "interruption":
      return { category: "session", label: "Interruption", text: "The user talked over Omnio" };
    case "event":
      return {
        category: "event",
        label: `Event · ${item.source}${row.allowInterruptingUser ? " · may interrupt user" : ""}`,
        text: item.content,
        payloads: [{ label: "Content", json: item.content }],
      };
    case "tool_call":
      return {
        category: "tool",
        label: `Tool · ${item.name} · ${row.result?.status ?? "running"}`,
        text: item.arguments,
        payloads: [
          { label: `Arguments · ${RUN_BY[row.runBy ?? "unknown"]}`, json: item.arguments },
          ...(row.result?.output ? [{ label: "Result", json: row.result.output }] : []),
        ],
      };
    case "tool_result":
      return { category: "tool", label: `Tool result · ${item.status}`, text: item.output, payloads: [{ label: "Result", json: item.output }] };
  }
}

/** Which side a row is on: `out` what the user and the app send, `in` what comes back. */
const sideOf = (category: Category) => (category === "session" ? "mid" : ["user", "event", "state"].includes(category) ? "out" : "in");

/** The class names of two categories, kept from before the categories were renamed. */
const styleOf = (category: Category) => ({ omnio: "agent", session: "status" })[category as string] ?? category;

/** The rows as text, a line each, for the clipboard. */
function rowsText(rows: readonly DebugRow[], start: number): string {
  return rows
    .map((row) => {
      const { label, text, payloads } = viewOf(row);
      const said = payloads?.length ? payloads.map((p) => `${payloads.length > 1 ? `${p.label}: ` : ""}${p.json}`).join(" → ") : "";
      return `${clock((row.at - start) / 1000)}  ${label}: ${row.kind === "error" ? [text, said].filter(Boolean).join(" ") : said || text}`;
    })
    .join("\n");
}

/** To where the State tab shows a name's content as it is now. */
function StateLink({ name, onOpen }: { name: string; onOpen: (name: string) => void }) {
  return (
    <button type="button" className="sx-debug-link" title={`${name} as it is now, on the State tab`} onClick={() => onOpen(name)}>
      Current state
    </button>
  );
}

function Item({ row, start, onOpenState }: { row: DebugRow; start: number; onOpenState: (name: string) => void }) {
  const { category, label, text, payloads } = viewOf(row);
  const docs = rowDocs(row);
  const time = <time>{clock((row.at - start) / 1000)}</time>;
  let body: ReactNode;
  if (category === "session")
    body = (
      <div className="sx-debug-meta">
        <span>{text}</span>
        {time}
      </div>
    );
  else if (payloads && category !== "error")
    body = (
      <Fold
        summary={
          <>
            <span>{label}</span>
            <code>{text}</code>
            {time}
          </>
        }
        payloads={payloads}
      />
    );
  else
    body = (
      <>
        <div className="sx-debug-meta">
          <span>{label}</span>
          {time}
        </div>
        <div className="sx-debug-body">
          {text}
          {payloads?.map((p) => (
            <Json key={p.label} text={pretty(p.json)} />
          ))}
        </div>
      </>
    );
  return (
    <li className={`sx-debug-item sx-debug-${styleOf(category)} is-${sideOf(category)}`}>
      {body}
      {(docs.length > 0 || row.kind === "state") && (
        <div className="sx-debug-links">
          {row.kind === "state" && <StateLink name={row.name} onOpen={onOpenState} />}
          <Docs links={docs} />
        </div>
      )}
    </li>
  );
}

// ── The Raw messages tab ─────────────────────────────────────────────────────

const typeOf = (entry: ConversationLogEntry): string => (entry.message as { type: string }).type;

/** Whether a message is about a name of the app's state. */
const isAboutState = (entry: ConversationLogEntry, name: string) =>
  ["state", "state_rejected"].includes(typeOf(entry)) && (entry.message as { name?: string }).name === name;

/** Hidden until asked for: there are so many that nothing else shows. */
const NOISY = ["agent_output_text", "agent_output_audio", "position", "playback_position"];

/** Messages as JSON, one a line, for the clipboard and the file. */
const logText = (log: readonly ConversationLogEntry[]) =>
  log.map((e) => JSON.stringify({ at: new Date(e.at).toISOString(), dir: e.dir, message: e.message })).join("\n") + "\n";

/** The groups' colors, taken in turn. Blue is for what is sent. */
const RAIL_COLORS = ["#c9a5ff", "#ffb787", "#6fd6c5", "#f39ac7", "#e3d477"];

function RawMessage({
  row: { entry, rails, head },
  start,
  focused,
  onOpenState,
  onFold,
}: {
  row: GroupedRow;
  start: number;
  focused: boolean;
  onOpenState: (name: string) => void;
  onFold: (key: string) => void;
}) {
  const type = typeOf(entry);
  const { name } = entry.message as { name?: string };
  const doc = messageDoc(entry.dir, type);
  const json = JSON.stringify(entry.message);
  const { type: _type, ...rest } = entry.message;
  const state = (type === "state" || type === "state_rejected") && name !== undefined;
  return (
    <li className={`is-${entry.dir}${focused ? " is-focused" : ""}`} data-seq={entry.seq} data-dir={entry.dir}>
      {rails.map((r) => {
        const style = { "--column": r.column, "--color": RAIL_COLORS[r.color % RAIL_COLORS.length] } as CSSProperties;
        const name = head && `${head.folded ? "Show" : "Hide"} the other ${head.others} of ${head.label}`;
        return (
          <div key={r.key} className={`sx-rail${r.up ? " is-up" : ""}${r.down ? " is-down" : ""}${r.dot ? " is-dot" : ""}`} style={style}>
            {head?.key === r.key && (
              <button type="button" title={name} aria-label={name} aria-expanded={!head.folded} onClick={() => onFold(r.key)}>
                {head.folded ? <ChevronRight aria-hidden /> : <ChevronDown aria-hidden />}
              </button>
            )}
          </div>
        );
      })}
      <Fold
        open={focused}
        summary={
          <>
            <span>
              <i aria-label={entry.dir === "in" ? "received" : "sent"}>{entry.dir === "in" ? "←" : "→"}</i> {type}
            </span>
            <code>{JSON.stringify(rest)}</code>
            {head?.folded && <small>+{head.others}</small>}
            <time>{clock((entry.at - start) / 1000)}</time>
          </>
        }
        payloads={[{ json }]}
      />
      {(doc || state) && (
        <div className="sx-debug-links">
          {state && <StateLink name={name} onOpen={onOpenState} />}
          {doc && <Docs links={[doc]} />}
        </div>
      )}
    </li>
  );
}

// ── The Timeline tab ─────────────────────────────────────────────────────────

/** The zoom levels, in px a second. */
const SCALES = [5, 10, 20, 40, 80, 160, 320];

/** A mark's label, short: its tooltip has it all. */
function markLabel({ type, text, bad, output }: Mark): string {
  if (output?.heard) return output.heard.percent ? `heard ${output.heard.percent}%` : "not heard";
  if (type === "tool_result") return `${bad ? "✗" : "✓"} ${text || type}`;
  if (type.startsWith("tool_")) return text;
  if (type === "state" || type === "event") return `${type} ${text}`;
  return type.replace(/^(interaction|agent_output)_/, "");
}

/** The messages where they fall in time, in two lanes, with errors and reconnects across both. Each message leads to its raw one. */
function LaneView({ log, feed, start, scale, onOpen }: { log: readonly ConversationLogEntry[]; feed: readonly FeedItem[]; start: number; scale: number; onOpen: (seq: number) => void }) {
  const lanes = useMemo(() => lanesOf(log), [log]);
  const { notes: noted, gaps } = useMemo(() => notesOf(feed), [feed]);
  const notes = placeNotes(noted, start, scale);
  const bars = placeBars(lanes.bars, start, scale);
  const marks = placeMarks(lanes.marks, start, scale);
  const y = (at: number) => ((at - start) / 1000) * scale;
  const bottom = Math.max(y(log.at(-1)?.at ?? start), ...bars.map((b) => b.top + b.height), ...marks.map((m) => m.top), ...notes.map((n) => n.top)) + 32;
  const step = [1, 2, 5, 10, 30, 60].find((s) => s * scale >= 48) ?? 60;
  const when = (at: number) => clock((at - start) / 1000);
  return (
    <div className="sx-lanes">
      <div className="sx-lanes-head">
        <span>Omnio</span>
        <span>User and app</span>
      </div>
      <div className="sx-lanes-body" style={{ height: bottom }}>
        {Array.from({ length: Math.floor(bottom / (step * scale)) + 1 }, (_, i) => (
          <div key={i} className="sx-lanes-tick" style={{ top: i * step * scale }}>
            {`${Math.floor((i * step) / 60)}:${String((i * step) % 60).padStart(2, "0")}`}
          </div>
        ))}
        {gaps.map((g) => (
          <div key={g.from} className={`sx-lanes-gap${g.to !== undefined && !g.back ? " is-failed" : ""}`} style={{ top: y(g.from), height: Math.max(4, (g.to !== undefined ? y(g.to) : bottom) - y(g.from)) }} />
        ))}
        {marks
          .filter((m) => m.lane === "user" && (m.type === "state" || m.type === "tool_result"))
          .map((m) => (
            <button
              key={m.seq}
              type="button"
              className={`sx-lanes-state${m.type === "tool_result" ? ` is-result${m.bad ? " is-bad" : ""}` : ""}`}
              style={{ top: m.y }}
              tabIndex={-1}
              title={`${when(m.at)} ${m.type} ${m.text}`}
              aria-label={`${m.type} ${m.text}`}
              onClick={() => onOpen(m.seq)}
            />
          ))}
        {(["omnio", "user"] as const).map((lane) => (
          <div key={lane} className={`sx-lane is-${lane}`}>
            {/* What the user didn't hear of a cancelled output, hanging below it; it takes no time. */}
            {bars
              .filter((b) => b.lane === lane && b.heard?.text && b.heard.rest)
              .map((b) => (
                <button
                  key={b.seq}
                  type="button"
                  className="sx-lane-unheard"
                  style={{ top: b.top + b.height, left: `${(b.column / b.columns) * 52}%`, width: `calc(${52 / b.columns}% - 2px)` }}
                  title={`Not heard:\n${b.heard!.rest}`}
                  onClick={() => onOpen(b.heard!.seq)}
                >
                  {b.heard!.rest}
                </button>
              ))}
            {bars
              .filter((b) => b.lane === lane)
              .map((b) => (
                <button
                  key={b.seq}
                  type="button"
                  className={`sx-lane-bar ${b.cancelled ? " is-cancelled" : ""}${b.heard && !b.heard.text ? " is-unheard" : ""}`}
                  style={{ top: b.top, height: b.height, left: `${(b.column / b.columns) * 52}%`, width: `calc(${52 / b.columns}% - 2px)` }}
                  title={`${when(b.from)} to ${when(b.to)}${b.cancelled ? ", cancelled" : ""}\n${b.heard ? `Heard (${b.heard.percent}%): ${b.heard.text || "nothing"}\nNot heard: ${b.heard.rest || "nothing"}` : b.text}`}
                  onClick={() => onOpen(b.seq)}
                >
                  {b.heard?.text || b.text || "…"}
                </button>
              ))}
            {lanes.ticks
              .filter((t) => t.lane === lane)
              .map((t) => (
                <button
                  key={t.seq}
                  type="button"
                  className="sx-lane-tick"
                  style={{ top: y(t.at) }}
                  tabIndex={-1}
                  title={`${when(t.at)} ${t.type}`}
                  aria-label={t.type}
                  onClick={() => onOpen(t.seq)}
                />
              ))}
            <svg className="sx-lane-leaders" aria-hidden>
              {marks
                .filter((m) => m.lane === lane)
                .map((m) => (
                  <g key={m.seq}>
                    <line x1="1" x2="9" y1={m.y} y2={m.top} />
                    {m.to !== undefined && <line className="is-call" x1="1" x2="1" y1={m.y} y2={Math.max(y(m.to), m.y + 2)} />}
                  </g>
                ))}
            </svg>
            {marks
              .filter((m) => m.lane === lane)
              .map((m) => (
                <button
                  key={m.seq}
                  type="button"
                  data-seq={m.seq}
                  className={`sx-lane-mark${m.bad ? " is-bad" : ""}${m.type === "tool_result" ? " is-result" : ""}`}
                  style={{ top: m.top }}
                  title={`${when(m.at)} ${m.type}${m.text ? `\n${m.text}` : ""}${m.detail ? `\n${m.detail}` : ""}`}
                  onClick={() => onOpen(m.seq)}
                >
                  {markLabel(m)}
                </button>
              ))}
          </div>
        ))}
        {notes.map((n) => (
          <div key={n.key} className={`sx-lanes-note is-${n.type}`} style={{ top: n.top }} title={`${when(n.at)} ${n.text}`}>
            {n.text}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── The panel ────────────────────────────────────────────────────────────────

type Tab = "conversation" | "timeline" | "audio" | "raw" | "state" | "recognition" | "settings";

/** A tab as it was when a link led away from it. */
type Place = { tab: Tab; focused: string | number | null; about: string | null; scrollTop: number };

const TABS: { id: Tab; label: string; name?: string }[] = [
  { id: "conversation", label: "Conversation" },
  { id: "timeline", label: "Timeline" },
  { id: "audio", label: "Audio", name: "Audio waveforms" },
  { id: "raw", label: "Raw", name: "Raw messages" },
  { id: "state", label: "State" },
  { id: "recognition", label: "Recognition" },
];

/**
 * DebugPanel rows for the browser's processing: what the browser applied, and what
 * was asked where it differs (Safari, for one, ignores a request for no noise suppression).
 */
function micDetails(applied: MediaTrackSettings, asked: MediaTrackConstraints): Record<string, string> {
  const askedFor = (c: ConstrainBoolean | undefined) => (typeof c === "boolean" || c === undefined ? c : (c.exact ?? c.ideal));
  const row = (value: boolean | undefined, wanted: boolean | undefined) =>
    wanted === undefined
      ? String(value ?? "not reported")
      : value === undefined
        ? `${wanted} (asked; the browser doesn't report it)`
        : value === wanted
          ? String(value)
          : `${value} (asked ${wanted})`;
  const latency = (applied as { latency?: number }).latency;
  return {
    "mic.echo_cancellation": row(applied.echoCancellation, askedFor(asked.echoCancellation)),
    "mic.noise_suppression": row(applied.noiseSuppression, askedFor(asked.noiseSuppression)),
    "mic.auto_gain_control": row(applied.autoGainControl, askedFor(asked.autoGainControl)),
    // The recording takes it off the microphone's track. Chrome reports it; not in TypeScript's DOM types yet.
    "mic.latency": latency === undefined ? "not reported" : `${Math.round(latency * 1000)} ms`,
  };
}

/** The microphone rows of the current conversation. */
function useMicRows(interaction: BrowserConversation): Record<string, string> {
  const [rows, setRows] = useState<Record<string, string>>({});
  useEffect(() => {
    const onMicrophone = ({ settings, constraints }: { settings: MediaTrackSettings; constraints: MediaTrackConstraints }) =>
      setRows(micDetails(settings, constraints));
    const onState = ({ new_status }: { new_status: string }) => new_status === "connecting" && setRows({});
    interaction.on("microphone_stream", onMicrophone);
    interaction.on("status_change", onState);
    return () => {
      interaction.off("microphone_stream", onMicrophone);
      interaction.off("status_change", onState);
    };
  }, [interaction]);
  return rows;
}

/**
 * Shows what goes on between the app and Omnio: the interaction id, the conversation
 * (messages, events, tool calls), its timeline and raw messages, errors, and exports.
 * Renders its own button, "Open debug", in the bar at the bottom; mount it once,
 * outside the app's screens, so it is available on all of them. Pass the return of
 * `useConversation`, created with `...showcaseOptions` (the Timeline and Raw messages tabs
 * need its log).
 */
export function OmnioDebugPanel({ omnio }: { omnio: OmnioTarget }) {
  // Only on the local and dev deployments: elsewhere there is no panel, and no log for it.
  return showcaseDebug() ? <DebugPanelShown omnio={omnio} /> : null;
}

function DebugPanelShown({ omnio }: { omnio: OmnioTarget }) {
  const interaction = toInteraction(omnio);
  const state = useSyncExternalStore(interaction.subscribe, interaction.getSnapshot);
  const log = useConversationLog(interaction);
  const appState = useConversationAppStateView(interaction);
  const micRows = useMicRows(interaction);
  const recorder = useMemo(() => new Recorder(interaction), [interaction]);
  useEffect(() => recorder.attach(), [recorder]);
  const hasRecording = useSyncExternalStore(recorder.subscribe, recorder.hasRecording);

  const feed = feedOf(interaction);
  const feedItems = useSyncExternalStore(feed.subscribe, feed.getItems);
  const problems = useSyncExternalStore(feed.subscribe, feed.getProblems);

  const details = conversationDetails(state, micRows);
  const grant = showcaseGrant(state);
  const rows = useMemo(() => debugRows(state.transcript, feedItems, log, grant), [state.transcript, feedItems, log, grant]);
  const start = rows[0]?.at ?? log[0]?.at ?? 0;

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("conversation");
  const isLog = tab === "conversation" || tab === "timeline" || tab === "raw";
  // State updates can outnumber everything else in a conversation.
  const [hiddenRows, setHiddenRows] = useHidden("conversation", ["state"]);
  const [hiddenTypes, setHiddenTypes] = useHidden("raw", NOISY);
  // What a link led to: a state's name on the State tab, a message's number on the Raw messages tab.
  const [focused, setFocused] = useState<string | number | null>(null);
  const [zoom, setZoom] = useState(3);
  const scale = SCALES[zoom]!;
  // Where links led from, for the way back.
  const [trail, setTrail] = useState<Place[]>([]);
  const returning = useRef<Place | null>(null);
  const go = (to: Tab, at: string | number | null = null) => {
    setTrail([...trail, { tab, focused, about, scrollTop: listRef.current?.scrollTop ?? 0 }]);
    setFocused(at);
    setTab(to);
  };
  const goBack = () => {
    const place = trail.at(-1);
    if (!place) return;
    returning.current = place;
    setTrail(trail.slice(0, -1));
    setTab(place.tab);
    setFocused(place.focused);
    setAbout(place.about);
  };
  const openState = (name: string) => go("state", name);
  // The state's name that the Raw messages and Timeline tabs are narrowed down to.
  const [about, setAbout] = useState<string | null>(null);
  const logAbout = about === null ? log : log.filter((e) => isAboutState(e, about));

  const shownRows = rows.filter((row) => !hiddenRows.includes(viewOf(row).category));
  // A message a link led to shows in any case.
  const shownLog = logAbout.filter((e) => about !== null || !hiddenTypes.includes(typeOf(e)) || (tab === "raw" && e.seq === focused));
  // The groups of raw messages folded to their first one, until the next conversation.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setFolded(new Set()), [state.interaction_id]);
  const toggleFold = (key: string) => setFolded((was) => new Set(was.has(key) ? [...was].filter((k) => k !== key) : [...was, key]));
  const grouped = groupRows(tab === "raw" ? shownLog : [], folded, focused);
  const heads = grouped.rows.flatMap((row) => row.head ?? []);
  const allFolded = heads.length > 0 && heads.every((head) => head.folded);
  const rowCounts = rows.map((row) => viewOf(row).category);
  const typeCounts = log.map(typeOf);
  const count = (all: readonly string[], id: string) => all.filter((x) => x === id).length;

  const listRef = useRef<HTMLDivElement>(null);
  // The list follows new entries only while the reader is at its end. Once
  // they scroll up to read, it stays put until they scroll back down.
  const following = useRef(true);

  // Opening the panel or changing tab starts at what a link led to, or else at the end (the tabs that aren't a log: at the top).
  useEffect(() => {
    const el = listRef.current;
    const target =
      focused !== null && [...(el?.querySelectorAll<HTMLElement>("[data-state-name], [data-seq]") ?? [])].find((e) => (e.dataset.stateName ?? Number(e.dataset.seq)) === focused);
    following.current = !target;
    const place = returning.current;
    returning.current = null;
    if (!el) return;
    if (place) {
      el.scrollTop = place.scrollTop;
      following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      return;
    }
    el.scrollTop = isLog ? el.scrollHeight : 0;
    if (!target) return;
    target.scrollIntoView({ block: tab === "state" ? "start" : "center" });
    target.focus({ preventScroll: true });
  }, [tab, open, focused]);

  // Each tab the visitor looks at, as it comes into view: opening the panel counts for the tab it opens on.
  useEffect(() => {
    if (open) trackDebugTab(tab);
  }, [open, tab]);

  // Zooming keeps what is in view in view.
  const zoomed = useRef(scale);
  useEffect(() => {
    const el = listRef.current;
    if (el && tab === "timeline" && !following.current) el.scrollTop *= scale / zoomed.current;
    zoomed.current = scale;
  }, [scale]);

  // Runs after every render: while Omnio speaks, entries grow without the lists getting longer.
  useEffect(() => {
    const el = listRef.current;
    if (el && isLog && following.current) el.scrollTop = el.scrollHeight;
  });

  // On wide screens the open panel takes its own column instead of covering the app.
  useEffect(() => {
    document.body.classList.toggle("sx-debug-open", open);
    return () => document.body.classList.remove("sx-debug-open");
  }, [open]);

  const stamp = () => state.interaction_id ?? "interaction";
  const empty = rows.length === 0;
  // The status, with an end by an error (failed) or a dropped connection (dropped) told apart, in red.
  const chip = conversationPhase(state);
  // The panel's button sits in the bottom bar, right of the app picker; without a bar, at the right edge.
  const barSlot = useBarDebugSlot();
  const toggle = (
    <button
      type="button"
      className={`sx-debug-toggle${barSlot ? " is-in-bar" : ""}`}
      aria-expanded={open}
      aria-controls="sx-debug-panel"
      onClick={() => setOpen(!open)}
    >
      <Wrench aria-hidden />
      <span className="sx-debug-toggle-label">{open ? "Close debug" : "Open debug"}</span>
      {!open && problems.length > 0 && <span className="sx-debug-badge">{problems.length}</span>}
    </button>
  );

  const from = trail.at(-1);
  const backButton = from && (
    <button type="button" className="sx-debug-back" onClick={goBack}>
      <ArrowLeft aria-hidden />
      Back to {TABS.find((t) => t.id === from.tab)?.name ?? TABS.find((t) => t.id === from.tab)?.label}
    </button>
  );
  const narrowed = about !== null && (
    <button type="button" className="sx-debug-about" title="Show all messages" onClick={() => setAbout(null)}>
      State · {about}
      <X aria-hidden />
    </button>
  );
  const tabButton = ({ id, label, name }: { id: Tab; label: ReactNode; name?: string }) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={name} title={name}
      onClick={() => {
        if (id !== "raw" && id !== "timeline") setAbout(null);
        setTrail([]);
        setFocused(null);
        setTab(id);
      }}
    >
      {label}
    </button>
  );

  const toolbar =
    tab === "audio" ? null : tab === "state" ? (
      <Docs links={[{ label: "About state", path: "/omnio/state" }]} />
    ) : tab === "conversation" ? (
      <Filter
        options={Object.entries(CATEGORIES).map(([id, label]) => ({ id, label, count: count(rowCounts, id) }))}
        hidden={hiddenRows}
        onChange={setHiddenRows}
      />
    ) : tab === "raw" && narrowed ? (
      narrowed
    ) : tab === "raw" ? (
      <div className="sx-debug-raw-tools">
        <Filter
          options={[...new Set([...NOISY, ...typeCounts])].sort().map((id) => ({ id, label: id, count: count(typeCounts, id) }))}
          hidden={hiddenTypes}
          onChange={setHiddenTypes}
        />
        <IconButton
          name={allFolded ? "Unfold every output and tool call" : "Fold every output and tool call"}
          disabled={heads.length === 0}
          onClick={() => setFolded(new Set(allFolded ? [] : heads.map((head) => head.key)))}
        >
          {allFolded ? <ChevronsUpDown aria-hidden /> : <ChevronsDownUp aria-hidden />}
        </IconButton>
      </div>
    ) : (
      <div className="sx-debug-zoom">
        <button type="button" className="sx-debug-icon" title="Zoom out" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
          <ZoomOut aria-hidden />
        </button>
        <button type="button" className="sx-debug-icon" title="Zoom in" aria-label="Zoom in" disabled={zoom === SCALES.length - 1} onClick={() => setZoom(zoom + 1)}>
          <ZoomIn aria-hidden />
        </button>
        {narrowed}
      </div>
    );

  const exports =
    tab === "state" ? (
      <>
        <CopyButton what="the state" text={() => stateText(appState.rows)} disabled={appState.rows.length === 0} />
        <IconButton
          name="Download the state (JSON)"
          disabled={appState.rows.length === 0}
          onClick={() => download(`${stamp()}-state.json`, new Blob([stateText(appState.rows)], { type: "application/json" }))}
        >
          <Download aria-hidden />
        </IconButton>
      </>
    ) : tab === "raw" ? (
      <>
        <CopyButton what="the messages shown" text={() => logText(shownLog)} disabled={shownLog.length === 0} />
        <IconButton
          name="Download the messages shown (JSONL)"
          disabled={shownLog.length === 0}
          onClick={() => download(`${stamp()}-messages.jsonl`, new Blob([logText(shownLog)], { type: "application/jsonl" }))}
        >
          <Download aria-hidden />
        </IconButton>
      </>
    ) : (
      <>
        <CopyButton what="the conversation shown" text={() => rowsText(shownRows, start)} disabled={shownRows.length === 0} />
        <IconButton
          name="Export transcript"
          disabled={empty}
          onClick={() => download(`${stamp()}-transcript.json`, new Blob([exportTranscript(interaction, details)], { type: "application/json" }))}
        >
          <Download aria-hidden />
        </IconButton>
        <IconButton name="Export recording (WAV)" disabled={!hasRecording} onClick={() => download(`${stamp()}.wav`, recorder.exportWav(rows[0]?.at))}>
          <AudioLines aria-hidden />
        </IconButton>
        <IconButton
          name="Export recording, you and the agent apart (stereo WAV: you left, agent right)"
          disabled={!hasRecording}
          onClick={() => download(`${stamp()}-stereo.wav`, recorder.exportStereoWav(rows[0]?.at))}
        >
          <AudioWaveform aria-hidden />
        </IconButton>
      </>
    );

  return (
    <>
      {barSlot ? createPortal(toggle, barSlot) : toggle}
      {open && (
        <aside id="sx-debug-panel" className="sx-debug" aria-label="Debug panel">
          <ResizeEdge />
          <div className="sx-debug-head">
            <h2>Debug panel</h2>
            <span className={`sx-debug-chip sx-debug-chip-${chip}`}>{chip}</span>
          </div>
          {state.interaction_id && (
            <div className="sx-debug-id">
              <dl className="sx-debug-tip" data-tip="Interaction id" aria-label="Interaction id">
                <dd>{state.interaction_id}</dd>
              </dl>
              <CopyButton what="the interaction id" text={() => state.interaction_id ?? ""} />
            </div>
          )}
          {problems.length > 0 && (
            <ul className="sx-debug-errors" aria-label="Errors">
              {problems.map((text, i) => (
                <li key={i}>{text}</li>
              ))}
            </ul>
          )}
          <div className="sx-debug-tabs" role="tablist">
            {TABS.map(tabButton)}
            {tabButton({ id: "settings", label: <Gear aria-hidden />, name: "Settings" })}
          </div>
          {backButton && <div className="sx-debug-toolbar">{backButton}</div>}
          {(isLog || tab === "state") && (
            <div className="sx-debug-toolbar">
              {toolbar}
              <div className="sx-debug-exports">{exports}</div>
            </div>
          )}
          <div
            className="sx-debug-scroll"
            ref={listRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            }}
          >
            {tab === "settings" ? (
              <Settings details={details} />
            ) : tab === "state" ? (
              <AppStateRows
                rows={appState.rows}
                live={appState.live}
                focused={focused}
                updates={(name) => log.filter((e) => isAboutState(e, name)).length}
                onUpdates={(to, name) => {
                  setAbout(name);
                  go(to, log.findLast((e) => isAboutState(e, name))?.seq ?? null);
                }}
              />
            ) : tab === "recognition" ? (
              <Recognition context={grant?.recognition_context} started={state.interaction_id !== null} />
            ) : tab === "audio" ? (
              hasRecording ? (
                <AudioView
                  recorder={recorder}
                  log={log}
                  rows={rows}
                  start={start}
                  live={state.status !== "idle" && state.status !== "ended"}
                  onOpen={(seq) => go("raw", seq)}
                />
              ) : (
                <p className="sx-debug-empty">No audio yet. Start a conversation.</p>
              )
            ) : empty || (tab === "raw" && log.length === 0) ? (
              <p className="sx-debug-empty">Nothing yet. Start a conversation.</p>
            ) : tab === "timeline" ? (
              <LaneView log={logAbout} feed={about === null ? feedItems : []} start={start} scale={scale} onOpen={(seq) => go("raw", seq)} />
            ) : tab === "raw" ? (
              <ul className="sx-debug-list sx-debug-raw" style={{ "--columns": grouped.columns } as CSSProperties}>
                {grouped.rows.map((row) => (
                  <RawMessage key={row.entry.seq} row={row} start={start} focused={row.entry.seq === focused} onOpenState={openState} onFold={toggleFold} />
                ))}
                {shownLog.length === 0 && <li className="sx-debug-empty">No messages to show.</li>}
              </ul>
            ) : (
              <ul className="sx-debug-list">
                {shownRows.map((row) => (
                  <Item key={row.key} row={row} start={start} onOpenState={openState} />
                ))}
                {shownRows.length === 0 && <li className="sx-debug-empty">The filter hides every entry.</li>}
                {!hiddenRows.includes("user") && (state.hearing.final || state.hearing.nonfinal) && (
                  <li className="sx-debug-item sx-debug-hearing is-out">
                    <div className="sx-debug-meta">
                      <span>User · hearing</span>
                    </div>
                    <div className="sx-debug-body">
                      {state.hearing.final}
                      <span className="sx-debug-nonfinal">{state.hearing.nonfinal}</span>
                    </div>
                    <div className="sx-debug-links">
                      <Docs links={[messageDoc("in", "user_hearing")!]} />
                    </div>
                  </li>
                )}
              </ul>
            )}
          </div>
        </aside>
      )}
    </>
  );
}

function IconButton({ name, disabled, onClick, children }: { name: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="sx-debug-icon" title={name} aria-label={name} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}
