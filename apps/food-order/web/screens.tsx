import type { BrowserConversation } from "@soniox/client";
import { Car, ChevronRight, Mic } from "lucide-react";
import { useEffect, useRef } from "react";
import type { OrderState } from "../shared/order.ts";
import { Burger, BURGER_BOX } from "./burger.tsx";
import { imageUrl } from "./images.ts";
import { VoiceMeter } from "./voice-meter.ts";
import wordmarkUrl from "./mcsoniox-wordmark.svg";

/** The logo's frame (its viewBox): the burger and the wordmark are placed in it, in its units. */
const LOGO = { w: 568, h: 134 };
const WORDMARK = { x: 156.207, y: 31.0246, w: 411.6075, h: 77.3684 };
const placeIn = (b: { x: number; y: number; w: number; h: number }) => ({
  left: `${(b.x / LOGO.w) * 100}%`,
  top: `${(b.y / LOGO.h) * 100}%`,
  width: `${(b.w / LOGO.w) * 100}%`,
  height: `${(b.h / LOGO.h) * 100}%`,
});

/**
 * The brand lockup, drawn for the dark board: the burger and the wordmark. With a conversation the
 * burger talks along with Sunny while it's `live` (level and shut when she's quiet), and is in the
 * logo's pose otherwise. `size` is the wordmark's type size.
 */
export function Logo({ size = 40, conversation = null, live = false }: { size?: number; conversation?: BrowserConversation | null; live?: boolean }) {
  const height = Math.round(size * 1.4);
  const width = (height * LOGO.w) / LOGO.h;
  return (
    <span className="mc-logo" role="img" aria-label="McSoniox" style={{ width, height }}>
      <span style={placeIn(BURGER_BOX)}>
        <Burger conversation={conversation} live={live} size={(width * BURGER_BOX.w) / LOGO.w} />
      </span>
      <img src={wordmarkUrl} alt="" style={placeIn(WORDMARK)} />
    </span>
  );
}

/** The orb's bars, left to right: voice pitch, low and high vowel formants, sibilants (Hz). */
const BAR_BANDS = [
  [90, 300],
  [300, 900],
  [900, 2500],
  [2500, 7000],
] as const;
/** A bar's height in pixels: at rest, and at its band's loudest. */
const BAR = { min: 8, max: 24 };

/** The blue orb's bars, each following one frequency band of Sunny's voice as it sounds. */
function VoiceBars({ conversation }: { conversation: BrowserConversation }) {
  const orb = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const meter = new VoiceMeter(BAR_BANDS);
    const stopListening = meter.listen(conversation);
    const bars = [...orb.current!.querySelectorAll("i")];
    const shown = bars.map(() => 0);
    let raf = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const { bands } = meter.read(now);
      bars.forEach((bar, i) => {
        // Quick up, slower down, like a level meter.
        shown[i] += (bands[i] - shown[i]) * (bands[i] > shown[i] ? 0.6 : 0.18);
        bar.style.height = `${BAR.min + shown[i] * (BAR.max - BAR.min)}px`;
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stopListening();
      bars.forEach((bar) => bar.style.removeProperty("height"));
    };
  }, [conversation]);
  return (
    <span className="mc-orb" ref={orb} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/**
 * Sunny's presence in the top bar: speaking or listening while she's connected. When she isn't
 * (a reload mid-order, a dropped line), a button brings her back to the order that's on screen.
 */
export function VoiceOrb({
  mode,
  caption,
  conversation,
  onStart,
}: {
  mode: "speaking" | "listening" | "connecting" | "off";
  caption: string;
  conversation: BrowserConversation;
  onStart: () => void;
}) {
  if (mode === "off") {
    return (
      <button type="button" className="mc-voice is-off" onClick={onStart}>
        <span className="mc-orb" aria-hidden="true">
          <Mic size={22} strokeWidth={2.4} color="#fff" />
        </span>
        <span className="mc-caption">Talk to Sunny</span>
      </button>
    );
  }
  return (
    <div className={`mc-voice is-${mode}`}>
      <VoiceBars conversation={conversation} />
      <p className="mc-caption" aria-live="polite">
        {caption || (mode === "connecting" ? "Sunny’s coming to the screen…" : "Sunny is listening")}
      </p>
    </div>
  );
}

/** No car at the screen: the brand, a line, and the button that stands in for the car sensor. */
export function IdleScreen({ onArrive }: { onArrive: () => void }) {
  return (
    <div className="mc-idle">
      <div className="mc-idle-text">
        <Logo size={44} />
        <h1>We speak burger.</h1>
        <button type="button" className="mc-arrive" onClick={onArrive}>
          <Car size={28} strokeWidth={2.2} aria-hidden="true" />
          Start order
        </button>
      </div>
    </div>
  );
}

/** Paid: the order number, and on to the window. The screen resets by itself when the car leaves. */
export function ThankYouScreen({ order, conversation, live }: { order: OrderState; conversation: BrowserConversation; live: boolean }) {
  return (
    <div className="mc-thanks">
      <div className="mc-thanks-text">
        <Logo size={30} conversation={conversation} live={live} />
        <h1>Thank you!</h1>
        <p className="mc-order-line">
          Order <strong className="mc-order-no">{order.orderNumber}</strong>
        </p>
        <p className="mc-window">
          Pull up to the window
          <span className="mc-arrows" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <ChevronRight key={i} size={52} strokeWidth={2.75} />
            ))}
          </span>
        </p>
      </div>
      <div className="mc-thanks-photo">
        <img src={imageUrl("double-royale.png")} alt="" />
      </div>
    </div>
  );
}
