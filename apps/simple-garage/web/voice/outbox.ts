// The events on their way to the guide, paced. The API rejects events sent too
// fast (`rate_limited`, docs: /omnio/limits-and-quotas) and drops them, and a
// technician clicking or throwing quickly makes several a second. So nothing is sent as it happens: events accumulate here
// and go out together, one message per source (system first: the job; then
// user), in the order they happened, within two limits:
// - a gap: at most one message every `gapMs`;
// - a budget (`RateBudget`): at most `max` messages in any `windowMs`. To stay
//   on the safe side, it outlives an outbox (one per conversation): a reconnect
//   does not start from a full budget.
// When the API still rejects one (`rejected`), its lines go back to the front
// of the queue and nothing goes for a while, twice as long each time in a row.
// A long backlog keeps only its latest `maxLines` lines: older ones are stale.
// Nor do they cut the guide off: Omnio may stop speaking on any event that
// arrives while it talks (docs: /omnio/events, "Urgent events"; no flag
// prevents it), so while the guide speaks the outbox holds them (`setHeld`)
// and lets them go `settleMs` after it stops, once the guide has finished
// (a turn can be several outputs with a short pause between). An urgent event
// (`urgent`, a throw) is the exception: it skips the hold and goes out as soon
// as the limits allow, with allow_interrupting_user, so the guide reacts at
// once; what waits from the same source goes with it (it costs no extra
// message, and the guide is interrupted anyway).
// Pure apart from the clock and timer it is given; tested in tests/outbox.test.ts.
import type { EventSource } from "../../../../shared/protocol.ts";

export type Outgoing = { source: EventSource; content: string; urgent?: boolean };

export const OUTBOX_GAP_MS = 1500;
export const OUTBOX_SETTLE_MS = 800;
/** The budget: at most this many messages in any window. */
export const OUTBOX_MAX_PER_WINDOW = 15;
export const OUTBOX_WINDOW_MS = 60_000;
/** After a rejection: the first pause, doubled for each one in a row, up to the longest. */
export const OUTBOX_BACKOFF_MS = 5_000;
export const OUTBOX_BACKOFF_MAX_MS = 60_000;
/** The most lines one message carries (the latest). */
export const OUTBOX_MAX_LINES = 10;

type Timer = { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };

const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** How many messages may go: a sliding window, and a pause after the API said too many. */
export class RateBudget {
  private sentAt: number[] = [];
  private pausedUntil = -Infinity;
  private backoffMs = 0;
  private lastRejectedAt = -Infinity;

  constructor(
    readonly max = OUTBOX_MAX_PER_WINDOW,
    readonly windowMs = OUTBOX_WINDOW_MS,
    private readonly backoff = { first: OUTBOX_BACKOFF_MS, max: OUTBOX_BACKOFF_MAX_MS },
  ) {}

  /** The earliest time the next message may go (in the past: now). */
  nextAt(now: number): number {
    this.sentAt = this.sentAt.filter((t) => now - t < this.windowMs);
    const byWindow = this.sentAt.length < this.max ? -Infinity : this.sentAt[0] + this.windowMs;
    return Math.max(byWindow, this.pausedUntil);
  }

  record(now: number) {
    this.sentAt.push(now);
    // a window without a rejection: the next one starts from the first pause again
    if (now - this.lastRejectedAt >= this.windowMs) this.backoffMs = 0;
  }

  /** The API rejected a message as too fast: pause, longer each time in a row, and count the window as full. */
  rejected(now: number) {
    this.backoffMs = Math.min(this.backoff.max, this.backoffMs ? this.backoffMs * 2 : this.backoff.first);
    this.lastRejectedAt = now;
    this.pausedUntil = now + this.backoffMs;
  }
}

export class Outbox {
  private waiting: Outgoing[] = [];
  private lastSentAt = -Infinity;
  private lastBatch: { at: number; events: Outgoing[] } | null = null;
  private handle: unknown = null;
  private held = false;
  /** Not before this time: the guide has only just stopped speaking. */
  private notBefore = -Infinity;

  constructor(
    private readonly send: (source: EventSource, content: string, urgent: boolean) => void,
    private readonly now: () => number = Date.now,
    private readonly gapMs = OUTBOX_GAP_MS,
    private readonly timer: Timer = realTimer,
    private readonly settleMs = OUTBOX_SETTLE_MS,
    private readonly budget = new RateBudget(),
    private readonly maxLines = OUTBOX_MAX_LINES,
  ) {}

  /** Hold everything while the guide speaks; on release, send what waits once it has been quiet `settleMs`. */
  setHeld(held: boolean) {
    if (held === this.held) return;
    this.held = held;
    this.cancelTimer();
    if (!held) {
      this.notBefore = this.now() + this.settleMs;
      this.pump();
    }
  }

  push(events: readonly Outgoing[]) {
    this.waiting.push(...events);
    this.pump();
  }

  /**
   * The API rejected an event as too fast (event_rejected, rate_limited): the last message sent is taken to be the
   * one, and goes back to the front of the queue; the budget pauses. A rejection long after it (or a second one for
   * the same message) only pauses.
   */
  rejected() {
    const now = this.now();
    this.budget.rejected(now);
    if (this.lastBatch && now - this.lastBatch.at < 10_000) this.waiting.unshift(...this.lastBatch.events);
    this.lastBatch = null;
    this.cancelTimer();
    this.pump();
  }

  /** Forget what waits (the conversation ended). */
  clear() {
    this.waiting = [];
    this.lastBatch = null;
    this.cancelTimer();
  }

  private cancelTimer() {
    if (this.handle !== null) this.timer.clear(this.handle);
    this.handle = null;
  }

  private pump() {
    if (!this.waiting.length || this.handle !== null) return;
    const firstUrgent = this.waiting.find((e) => e.urgent);
    if (this.held && !firstUrgent) return;
    const now = this.now();
    const at = Math.max(this.lastSentAt + this.gapMs, this.budget.nextAt(now), firstUrgent ? -Infinity : this.notBefore);
    if (at > now) {
      this.handle = this.timer.set(() => {
        this.handle = null;
        this.pump();
      }, at - now);
      return;
    }
    const source: EventSource = firstUrgent ? firstUrgent.source : this.waiting.some((e) => e.source === "system") ? "system" : "user";
    const batch = this.waiting.filter((e) => e.source === source);
    this.waiting = this.waiting.filter((e) => e.source !== source);
    const urgent = batch.some((e) => e.urgent);
    this.lastSentAt = now;
    this.lastBatch = { at: now, events: batch };
    this.budget.record(now);
    // the same line many times over (a part taken off and put back again and again while the guide spoke): once,
    // where it last happened; a long backlog only its latest lines
    const lines = batch.map((e) => e.content).filter((c, i, all) => all.lastIndexOf(c) === i).slice(-this.maxLines);
    this.send(source, lines.join("\n"), urgent);
    this.pump();
  }
}
