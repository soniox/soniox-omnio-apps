// The card reader's "blink": the bright double beep a contactless terminal
// makes when a payment goes through. Synthesized with Web Audio, no file.
let ctx: AudioContext | null = null;

export function playApproved() {
  try {
    ctx ??= new AudioContext();
    const now = ctx.currentTime;
    // Two short, rising tones, like a contactless reader.
    for (const [start, freq] of [
      [0, 1568],
      [0.13, 2093],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, now + start);
      gain.gain.linearRampToValueAtTime(0.18, now + start + 0.008);
      gain.gain.setValueAtTime(0.18, now + start + 0.075);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + 0.17);
    }
  } catch {
    // No audio: the screen still shows "Approved".
  }
}
