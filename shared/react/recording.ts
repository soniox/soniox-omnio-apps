// The DebugPanel's exports: the conversation's timeline as JSON, and its audio as a
// WAV file recorded in the browser from the SDK's taps (the API offers no audio
// download): the microphone as sent and Omnio's speech as played, lined up in time on
// the timeline's clock (`wall_at`), so the WAV's seconds match the transcript's. Mixed
// into one channel, or apart in two: the person left, Omnio right.
import type { BrowserConversation, BrowserConversationSnapshot } from "@soniox/client";
import { debugRows, feedOf, type DebugRow } from "./debug-feed.ts";
import { showcaseGrant } from "./grant.ts";

/**
 * A gap in a track's audio shorter than this is closed up: the audio after it follows on
 * without silence. Longer than the jitter of the chunks' times, shorter than a real gap
 * (audio not sent, or a tap restarted).
 */
const GAP_MS = 30;

/** Samples per entry of a chunk's peak summary, for waveforms drawn many times a second. */
const SUMMARY_BLOCK = 256;

/**
 * The lowest and highest sample of each of a run of buckets; 0 and 0 where a bucket has no
 * audio. With `line`, each bucket holds one value of the waveform instead, in both.
 */
export type Peaks = { min: Float32Array; max: Float32Array; line?: boolean };

/**
 * One mono track. Its chunks follow one another by their sample counts, and the chunks'
 * times only say where the track starts, and where it skips audio.
 *
 * A chunk's time is when it reached the page, less its length, so a busy page makes it
 * late; never early. A chunk's time less the duration of all the audio before it is
 * then when the track started, plus that chunk's lateness, plus any audio skipped
 * before it: the earliest of these over the chunks is the best guess of the start.
 * Audio skipped makes every later chunk say a later start; a busy page makes a few
 * chunks say one, and then they agree again. So each chunk is placed by the earliest
 * start that it and every chunk after it say, and the track moves on to a later start
 * only by more than GAP_MS.
 */
export class Track {
  private chunks: { at: number; samples: Float32Array }[] = [];
  private frames = 0;
  /** Each chunk's peak summary, per SUMMARY_BLOCK samples, made the first time a waveform asks. */
  private summaries: (Peaks | undefined)[] = [];

  constructor(readonly rate: number) {}

  /** `at`: the Date.now() of the chunk's first sample (the tap's `wall_at`). */
  add(samples: Float32Array, at: number): void {
    this.chunks.push({ at, samples });
    this.frames += samples.length;
  }

  /** The samples recorded, without the gaps. */
  get length(): number {
    return this.frames;
  }

  /** Each chunk's offset in samples from the track's start, and the start (Date.now() ms). */
  private place(): { start: number; offsets: number[] } {
    const ms = 1000 / this.rate;
    const said: number[] = [];
    let before = 0;
    for (const { at, samples } of this.chunks) {
      said.push(at - before * ms);
      before += samples.length;
    }
    // The earliest start said by each chunk and the ones after it.
    for (let i = said.length - 2; i >= 0; i--) said[i] = Math.min(said[i]!, said[i + 1]!);
    const start = said[0] ?? 0;
    let anchor = start;
    before = 0;
    const offsets = this.chunks.map(({ samples }, i) => {
      if (said[i]! - anchor > GAP_MS) anchor = said[i]!;
      const offset = Math.round((anchor - start) / ms) + before;
      before += samples.length;
      return offset;
    });
    return { start, offsets };
  }

  /**
   * The waveform of the track from `from` to `to` (Date.now() ms), in `buckets` buckets,
   * with the track moved by `shiftMs`. Zoomed out, it reads each chunk's peak summary,
   * made once, so it costs little enough to draw several times a second; zoomed in, it
   * reads the samples themselves. With fewer samples than buckets, `line` is true and
   * each bucket holds the waveform's value at its middle (NaN where there is no audio),
   * for a line through the samples.
   */
  peaks(from: number, to: number, buckets: number, shiftMs = 0): Peaks {
    const min = new Float32Array(buckets);
    const max = new Float32Array(buckets);
    if (!this.chunks.length || to <= from) return { min, max };
    const { start, offsets } = this.place();
    const msPerSample = 1000 / this.rate;
    const perBucket = (to - from) / buckets;
    const samplesPerBucket = perBucket / msPerSample;
    const startOf = (i: number) => start + shiftMs + offsets[i]! * msPerSample;

    if (samplesPerBucket < 1) {
      min.fill(Number.NaN);
      max.fill(Number.NaN);
      // The chunk that holds each bucket's middle, found by halving over the chunks' start times.
      for (let b = 0; b < buckets; b++) {
        const t = from + (b + 0.5) * perBucket;
        let lo = 0;
        let hi = this.chunks.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (startOf(mid) <= t) lo = mid;
          else hi = mid - 1;
        }
        const samples = this.chunks[lo]!.samples;
        const pos = (t - startOf(lo)) / msPerSample;
        if (pos < 0 || pos > samples.length - 1) continue;
        const k = Math.floor(pos);
        const v = samples[k]! + (samples[Math.min(k + 1, samples.length - 1)]! - samples[k]!) * (pos - k);
        min[b] = v;
        max[b] = v;
      }
      return { min, max, line: true };
    }

    const fine = samplesPerBucket < 2 * SUMMARY_BLOCK;
    this.chunks.forEach(({ samples }, i) => {
      const t0 = startOf(i);
      if (t0 > to || t0 + samples.length * msPerSample < from) return;
      if (fine) {
        const first = Math.max(0, Math.floor((from - t0) / msPerSample));
        const last = Math.min(samples.length, Math.ceil((to - t0) / msPerSample));
        for (let k = first; k < last; k++) {
          const bucket = Math.floor((t0 + k * msPerSample - from) / perBucket);
          if (bucket < 0 || bucket >= buckets) continue;
          const v = samples[k]!;
          if (v < min[bucket]!) min[bucket] = v;
          if (v > max[bucket]!) max[bucket] = v;
        }
        return;
      }
      const summary = (this.summaries[i] ??= summarize(samples));
      for (let b = 0; b < summary.min.length; b++) {
        const bucket = Math.floor((t0 + b * SUMMARY_BLOCK * msPerSample - from) / perBucket);
        if (bucket < 0 || bucket >= buckets) continue;
        if (summary.min[b]! < min[bucket]!) min[bucket] = summary.min[b]!;
        if (summary.max[b]! > max[bucket]!) max[bucket] = summary.max[b]!;
      }
    });
    return { min, max };
  }

  /** When the track's last sample ends (Date.now() ms), or null before any. */
  get endsAt(): number | null {
    const last = this.chunks.length - 1;
    if (last < 0) return null;
    const { start, offsets } = this.place();
    return start + ((offsets[last]! + this.chunks[last]!.samples.length) * 1000) / this.rate;
  }

  /** When the track's first sample was taken (Date.now() ms), or null before any. */
  get startedAt(): number | null {
    return this.chunks.length ? this.place().start : null;
  }

  /** The track at `rate`, linearly resampled, from `startedAt` on. */
  render(rate: number): Float32Array {
    const { offsets } = this.place();
    const last = this.chunks.length - 1;
    const flat = new Float32Array(last < 0 ? 0 : offsets[last]! + this.chunks[last]!.samples.length);
    this.chunks.forEach(({ samples }, i) => flat.set(samples, offsets[i]));
    if (rate === this.rate || !flat.length) return flat;
    const out = new Float32Array(Math.floor((flat.length * rate) / this.rate));
    const step = this.rate / rate;
    for (let i = 0; i < out.length; i++) {
      const pos = i * step;
      const a = Math.floor(pos);
      const b = Math.min(a + 1, flat.length - 1);
      out[i] = flat[a]! + (flat[b]! - flat[a]!) * (pos - a);
    }
    return out;
  }
}

/** The lowest and highest sample of each SUMMARY_BLOCK samples. */
function summarize(samples: Float32Array): Peaks {
  const blocks = Math.ceil(samples.length / SUMMARY_BLOCK);
  const min = new Float32Array(blocks);
  const max = new Float32Array(blocks);
  for (let b = 0; b < blocks; b++) {
    let lo = 0;
    let hi = 0;
    for (let i = b * SUMMARY_BLOCK, end = Math.min(i + SUMMARY_BLOCK, samples.length); i < end; i++) {
      const v = samples[i]!;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[b] = lo;
    max[b] = hi;
  }
  return { min, max };
}

/** Records one BrowserConversation's audio from its `microphone_audio` and `played_audio` taps. Starts over with each conversation. */
export class Recorder {
  private user: Track | null = null;
  private agent: Track | null = null;
  /** Seconds from Omnio's audio handed to the output to its sound, as the player estimates. */
  private latency = 0;
  /** Seconds from the person's sound to the microphone's samples, as the browser reports (Chrome), or 0. */
  private inputLatency = 0;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly interaction: BrowserConversation) {}

  /** Start listening to the taps. Returns the function that stops it. */
  attach(): () => void {
    const interaction = this.interaction;
    const onMic = (pcm: Int16Array, info: { wall_at: number; sample_rate: number; sent: boolean }) => {
      if (!info.sent) return;
      if (!this.user || this.user.rate !== info.sample_rate) this.user = new Track(info.sample_rate);
      const samples = new Float32Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i]! / 0x8000;
      this.user.add(samples, info.wall_at);
      if (this.user.length === pcm.length) this.changed();
    };
    const onPlayed = (samples: Float32Array, info: { wall_at: number; sample_rate: number; latency_s: number }) => {
      if (!this.agent || this.agent.rate !== info.sample_rate) this.agent = new Track(info.sample_rate);
      this.latency = info.latency_s;
      this.agent.add(samples, info.wall_at);
      if (this.agent.length === samples.length) this.changed();
    };
    const onStream = ({ settings }: { settings: MediaTrackSettings }) => {
      // `latency` is in the spec and Chrome, not yet in TypeScript's DOM types.
      const latency = (settings as { latency?: number }).latency;
      this.inputLatency = typeof latency === "number" && latency >= 0 && latency < 1 ? latency : 0;
    };
    const onState = (update: { new_status: string; old_status: string }) => {
      if (update.new_status === "connecting") {
        this.user = null;
        this.agent = null;
        this.changed();
      }
    };
    interaction.on("microphone_audio", onMic);
    interaction.on("played_audio", onPlayed);
    interaction.on("microphone_stream", onStream);
    interaction.on("status_change", onState);
    return () => {
      interaction.off("microphone_stream", onStream);
      interaction.off("microphone_audio", onMic);
      interaction.off("played_audio", onPlayed);
      interaction.off("status_change", onState);
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly hasRecording = (): boolean => Boolean(this.user?.length || this.agent?.length);

  private changed(): void {
    for (const listener of this.listeners) listener();
  }

  /**
   * The two tracks at Omnio's output rate, lined up: the microphone as sent and Omnio as
   * played, each with its pad (in samples) from the WAV's 0 s. `origin` (Date.now() ms,
   * the timeline's first `at`) is the WAV's 0 s, unless a track starts before it.
   */
  private aligned(origin?: number) {
    const rate = this.agent?.rate ?? this.user?.rate ?? 24000;
    const user = this.user?.render(rate) ?? new Float32Array(0);
    const agent = this.agent?.render(rate) ?? new Float32Array(0);
    // The microphone's samples were taken `inputLatency` after the person made the sound.
    const userStart = this.user?.startedAt == null ? null : this.user.startedAt - this.inputLatency * 1000;
    // Omnio's track is what was handed to the sound card; it sounded `latency` later.
    const agentStart = this.agent?.startedAt == null ? null : this.agent.startedAt + this.latency * 1000;
    const starts = [origin, userStart, agentStart].filter((t): t is number => t != null);
    const zero = starts.length ? Math.min(...starts) : 0;
    const pad = (start: number | null) => (start === null ? 0 : Math.round(((start - zero) / 1000) * rate));
    return { rate, zero, user: { samples: user, pad: pad(userStart) }, agent: { samples: agent, pad: pad(agentStart) } };
  }

  /**
   * The two tracks for a replay, lined up as in the exports, as one stereo buffer's
   * channels (the user, then Omnio), with the Date.now() ms of their first sample. Made
   * on demand: it renders the whole recording.
   */
  replay(): { rate: number; zero: number; channels: [Float32Array, Float32Array] } | null {
    if (!this.hasRecording()) return null;
    const { rate, zero, user, agent } = this.aligned();
    return { rate, zero, channels: [placed(user.samples, user.pad), placed(agent.samples, agent.pad)] };
  }

  /**
   * The waveforms of the user and of Omnio from `from` to `to` (Date.now() ms), lined up
   * as in the exports: the microphone's track moved back by its input latency, Omnio's
   * forward by its output latency.
   */
  waveform(from: number, to: number, buckets: number): { user: Peaks; agent: Peaks } {
    const none = { min: new Float32Array(buckets), max: new Float32Array(buckets) };
    return {
      user: this.user?.peaks(from, to, buckets, -this.inputLatency * 1000) ?? none,
      agent: this.agent?.peaks(from, to, buckets, this.latency * 1000) ?? { min: new Float32Array(buckets), max: new Float32Array(buckets) },
    };
  }

  /** When the recording's last sample ends (Date.now() ms), or null before any. */
  endsAt(): number | null {
    const ends = [this.user?.endsAt, this.agent?.endsAt].filter((t): t is number => t != null);
    return ends.length ? Math.max(...ends) : null;
  }

  /** Mono WAV of the conversation: the person and Omnio mixed. See `aligned` for `origin`. */
  exportWav(origin?: number): Blob {
    const { rate, user, agent } = this.aligned(origin);
    return encodeMixedWav(user.samples, user.pad, agent.samples, agent.pad, rate);
  }

  /** Stereo WAV of the conversation: the person on the left channel, Omnio on the right. See `aligned` for `origin`. */
  exportStereoWav(origin?: number): Blob {
    const { rate, user, agent } = this.aligned(origin);
    return encodeWav([placed(user.samples, user.pad), placed(agent.samples, agent.pad)], rate);
  }
}

/** A track shifted right by `pad` samples. */
function placed(samples: Float32Array, pad: number): Float32Array {
  const out = new Float32Array(pad + samples.length);
  out.set(samples, pad);
  return out;
}

/**
 * 16-bit mono WAV mixing two mono tracks, each shifted right by its pad (in samples).
 * Where the two overlap their sum can exceed full scale; the whole mix is then
 * turned down to fit, rather than clipped.
 */
export function encodeMixedWav(first: Float32Array, firstPad: number, second: Float32Array, secondPad: number, sampleRate: number): Blob {
  const frames = Math.max(first.length + firstPad, second.length + secondPad);
  const mix = new Float32Array(frames);
  mix.set(first, firstPad);
  for (let i = 0; i < second.length; i++) mix[i + secondPad]! += second[i]!;
  let peak = 1;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(mix[i]!));
  if (peak > 1) for (let i = 0; i < frames; i++) mix[i]! /= peak;
  return encodeWav([mix], sampleRate);
}

/**
 * 16-bit PCM WAV with one channel per track, interleaved. A shorter track is padded with
 * silence to the longest. Samples beyond full scale are clipped.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const count = channels.length;
  const frames = Math.max(0, ...channels.map((c) => c.length));
  const bytes = frames * count * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, bytes, true);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c]![i] ?? 0));
      view.setInt16(44 + (i * count + c) * 2, sample * 0x7fff, true);
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** The details the DebugPanel shows for a conversation: the grant's, plus the audio formats from `interaction_ready`. */
export function conversationDetails(snapshot: BrowserConversationSnapshot, extra: Record<string, string> = {}): Record<string, string> {
  const ready = snapshot.ready;
  return {
    ...showcaseGrant(snapshot)?.details,
    // A gateway in front of Omnio (phone-support's line) reports its interaction's details here.
    ...(ready as { details?: Record<string, string> } | null)?.details,
    ...extra,
    ...(ready
      ? { Audio: `in ${ready.input_sample_rate ?? "auto"} Hz, out ${ready.output_sample_rate} Hz ${ready.output_format}` }
      : {}),
  };
}

/** A row of the DebugPanel's timeline as JSON: the SDK's item by its `type`, the panel's lines as `status`, `error`, `state` and `event_sent`. */
function exportRow(row: DebugRow, start: number): Record<string, unknown> {
  const at_s = Math.round((row.at - start) / 10) / 100;
  if (row.kind !== "item") {
    const { key: _key, at: _at, kind, ...rest } = row;
    return { at_s, type: kind, ...rest };
  }
  const { id: _id, at: _at, ...item } = row.item;
  return {
    at_s,
    ...item,
    ...(row.stillSpeaking && { still_speaking: true }),
    ...(row.allowInterruptingUser !== undefined && { allow_interrupting_user: row.allowInterruptingUser }),
    ...(row.runBy && { run_by: row.runBy }),
    ...(row.result && { result: { status: row.result.status, output: row.result.output } }),
  };
}

/** The conversation's timeline, as the DebugPanel shows it, as JSON text, times in seconds from its start. */
export function exportTranscript(interaction: BrowserConversation, details: Record<string, string> = conversationDetails(interaction.getSnapshot())): string {
  const snapshot = interaction.getSnapshot();
  const feed = feedOf(interaction);
  const rows = debugRows(snapshot.transcript, feed.getItems(), interaction.log.getSnapshot(), showcaseGrant(snapshot));
  const start = rows[0]?.at ?? 0;
  return JSON.stringify(
    {
      interaction_id: snapshot.interaction_id,
      details,
      exported_at: new Date().toISOString(),
      timeline: rows.map((row) => exportRow(row, start)),
      // The SDK's transcript as it is, without the panel's lines: the items of the stored transcript, in order.
      transcript: snapshot.transcript.map(({ id: _id, at: _at, ...item }) => item),
      errors: feed.getProblems(),
    },
    null,
    2,
  );
}
