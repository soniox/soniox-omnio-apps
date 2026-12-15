import { MessageSquareText, Mic, MicOff, PhoneOff } from "lucide-react";
import { useEffect, useState } from "react";
import { activity, type CallView } from "../lib/call.ts";
import jenna from "../assets/jenna.webp";
import { duration } from "../lib/format.ts";

function CallTimer({ startedAt }: { startedAt: number | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, []);

  return (
    <span className="call-timer">
      {startedAt ? duration(now - startedAt) : "Calling…"}
    </span>
  );
}

export function CallHeader({
  omnio,
  startedAt,
  compact,
  chatOpen,
  onToggleChat,
  onMute,
  onHangUp,
}: {
  omnio: CallView;
  startedAt: number | null;
  compact: boolean;
  chatOpen: boolean;
  onToggleChat: () => void;
  onMute: () => void;
  onHangUp: () => void;
}) {
  const MuteIcon = omnio.microphoneMuted ? MicOff : Mic;

  return (
    <header
      className={compact ? "call call--compact" : "call"}
      data-activity={activity(omnio)}
    >
      <div className="call-who">
        <div className="avatar" aria-hidden>
          <img src={jenna} alt="" />
        </div>
        <div className="call-names">
          <h1 className="call-name">Jenna</h1>
          <p className="call-dealer">Soniox Cars Palo Alto</p>
          <p className="call-meta">
            <CallTimer startedAt={startedAt} />
          </p>
        </div>
      </div>

      <div className="call-controls">
        <button
          type="button"
          className="round-button control"
          aria-pressed={omnio.microphoneMuted}
          aria-label={omnio.microphoneMuted ? "Unmute" : "Mute"}
          onClick={onMute}
        >
          <MuteIcon aria-hidden />
        </button>
        <button
          type="button"
          className="round-button control"
          aria-pressed={chatOpen}
          aria-label={chatOpen ? "Hide chat" : "Show chat"}
          onClick={onToggleChat}
        >
          <MessageSquareText aria-hidden />
        </button>
        <button
          type="button"
          className="round-button hangup-button"
          aria-label="Hang up"
          onClick={onHangUp}
        >
          <PhoneOff aria-hidden />
        </button>
      </div>
    </header>
  );
}
