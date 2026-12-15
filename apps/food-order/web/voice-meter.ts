import type { BrowserConversation, BrowserConversationPlayedAudioInfo } from "@soniox/client";

/** The FFT window: 1024 samples is ~43 ms at 24 kHz, about one phoneme. */
const N = 1024;

export type VoiceReading = {
  /** Loudness, 0–1 against its recent peak. */
  level: number;
  /** Each band's energy, 0–1 against that band's own recent peak, in the order the bands were given. */
  bands: number[];
};

/**
 * What Sunny is saying right now: loudness, and the energy in each of the given frequency bands
 * (in Hz). It reads the conversation's `played_audio` chunks at the moment they sound, so whatever
 * follows it moves with what's heard, not with what arrived. Each value is 0–1 against its own
 * recent peak, so any voice volume, and every band, fills the range.
 */
export class VoiceMeter {
  private chunks: { start: number; rate: number; samples: Float32Array }[] = [];
  private re = new Float32Array(N);
  private im = new Float32Array(N);
  private window = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  private peakLevel = 0.05;
  private peaks: number[];
  private silent: VoiceReading;

  constructor(private readonly ranges: readonly (readonly [number, number])[]) {
    this.peaks = ranges.map(() => 0);
    this.silent = { level: 0, bands: ranges.map(() => 0) };
  }

  /** Listen to a conversation's played audio. Returns the function that stops listening. */
  listen(conversation: BrowserConversation) {
    const onPlayed = (samples: Float32Array, info: BrowserConversationPlayedAudioInfo) => this.push(samples, info);
    const onEnded = () => (this.chunks = []);
    conversation.on("played_audio", onPlayed);
    conversation.on("ended", onEnded);
    return () => {
      conversation.off("played_audio", onPlayed);
      conversation.off("ended", onEnded);
    };
  }

  private push(samples: Float32Array, info: BrowserConversationPlayedAudioInfo) {
    this.chunks.push({ start: info.at + info.latency_s * 1000, rate: info.sample_rate, samples });
    // Keep about a second: enough to look back one window from any moment that's still to sound.
    const now = performance.now();
    while (this.chunks.length > 2 && this.chunks[1].start < now - 1000) this.chunks.shift();
  }

  /** The reading for what sounds at `now` (`performance.now()` time). */
  read(now: number): VoiceReading {
    const at = this.chunks.findLastIndex((c) => c.start <= now);
    if (at < 0) return this.silent;
    const chunk = this.chunks[at];
    let pos = Math.floor(((now - chunk.start) / 1000) * chunk.rate);
    if (pos > chunk.samples.length + N) return this.silent; // nothing has played for a while
    // The N samples that end now, back across chunk boundaries (the player's chunks are contiguous).
    let sum = 0;
    for (let i = N - 1, c = at; i >= 0; i--) {
      while (pos <= 0 && c > 0) pos += this.chunks[--c].samples.length;
      const s = pos > 0 ? (this.chunks[c].samples[pos - 1] ?? 0) : 0;
      pos--;
      sum += s * s;
      this.re[i] = s * this.window[i];
      this.im[i] = 0;
    }
    const rms = Math.sqrt(sum / N);
    if (rms < 0.006) return this.silent;
    fft(this.re, this.im);
    const hz = chunk.rate / N;
    // Peaks fall slowly (to half in about 4 s at 60 fps), so a quiet stretch doesn't look like shouting.
    const relative = (raw: number, peak: number) => {
      const next = Math.max(raw, peak * 0.997, 1e-9);
      return [Math.min(1, raw / next), next];
    };
    const [level, peakLevel] = relative(rms, this.peakLevel);
    this.peakLevel = peakLevel;
    const bands = this.ranges.map(([lo, hi], i) => {
      const a = Math.max(1, Math.round(lo / hz));
      const b = Math.min(N / 2, Math.max(a + 1, Math.round(hi / hz)));
      let e = 0;
      for (let k = a; k < b; k++) e += this.re[k] * this.re[k] + this.im[k] * this.im[k];
      const [v, peak] = relative(Math.sqrt(e / (b - a)), this.peaks[i]);
      this.peaks[i] = peak;
      return v;
    });
    return { level, bands };
  }
}

/** In-place radix-2 FFT. */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}
