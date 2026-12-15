import { MessageSquareOff, MessageSquareText, Send, X } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { Line } from "./lib/saved.ts";

/**
 * Text chat, for anyone who can't hear the call: the whole conversation as
 * text (every connection of it), what the assistant is hearing right now,
 * and a box to type instead of speaking.
 */
export function Assist({
  pill,
  lines,
  hearing,
  canType,
  onSend,
  onClose,
}: {
  /** The call's pill, while a call runs: it moves here from the bar, with the close button beside it. */
  pill: ReactNode;
  lines: Line[];
  hearing: string;
  canType: boolean;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  });

  return (
    <aside className="assist" aria-label="Text chat">
      {pill ? (
        <header className="assist-head has-pill">
          {pill}
          <button type="button" className="assist-close is-chat-off" aria-label="Close text chat" title="Close text chat" onClick={onClose}>
            <MessageSquareOff aria-hidden />
          </button>
        </header>
      ) : (
        <header className="assist-head">
          <MessageSquareText aria-hidden />
          <div>
            <h2>Text chat</h2>
            <p>Read the call, or type instead</p>
          </div>
          <button type="button" className="assist-close" aria-label="Close text chat" onClick={onClose}>
            <X aria-hidden />
          </button>
        </header>
      )}
      <div className="assist-log" ref={log} role="log" aria-live="polite">
        {lines.length === 0 && !hearing && <p className="assist-empty">Nothing said yet. Call, and the conversation shows up here.</p>}
        {lines.map((line) =>
          line.who === "note" ? (
            <p key={line.id} className="assist-note">
              {line.text}
            </p>
          ) : (
            <p key={line.id} className={`assist-line is-${line.who}`}>
              <span>{line.who === "you" ? (line.typed ? "You, typed" : "You") : "Insuriox"}</span>
              {line.text}
            </p>
          ),
        )}
        {hearing && (
          <p className="assist-line is-you is-hearing">
            <span>You</span>
            {hearing}
          </p>
        )}
      </div>
      <form
        className="assist-bar"
        onSubmit={(e) => {
          e.preventDefault();
          const text = draft.trim();
          if (text) {
            onSend(text);
            setDraft("");
          }
        }}
      >
        <input
          className="assist-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={canType ? "Type a message…" : "Call to type a message"}
          aria-label="Message"
          disabled={!canType}
        />
        <button type="submit" className="assist-send" aria-label="Send" disabled={!canType || !draft.trim()}>
          <Send aria-hidden />
        </button>
      </form>
    </aside>
  );
}
