// Phone sounds, synthesized: the ringtone when Soniox Air calls the traveler,
// and the ringback tone the traveler hears while their own call to support
// connects.
let ctx: AudioContext | null = null;
const audio = () => {
  const c = (ctx ??= new AudioContext());
  void c.resume();

  return c;
};

/** The phone ringing (an incoming call): a short marimba-like phrase, repeated until stopped. */
export function ringtone(): () => void {
  const c = audio();
  const out = c.createGain();
  out.gain.value = 0.22;
  out.connect(c.destination);
  const phrase = [659.25, 783.99, 987.77, 783.99, 659.25, 987.77];
  const note = (f: number, at: number) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "sine";
    o.frequency.value = f;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(1, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.28);
    o.connect(g);
    g.connect(out);
    o.start(at);
    o.stop(at + 0.3);
  };
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  const ring = () => {
    if (stopped) {
      return;
    }
    const t = c.currentTime + 0.02;
    phrase.forEach((f, i) => note(f, t + i * 0.16));
    phrase.forEach((f, i) => note(f, t + 1.1 + i * 0.16));
    timer = setTimeout(ring, 3600);
  };
  ring();

  return () => {
    stopped = true;
    clearTimeout(timer);
    out.gain.setTargetAtTime(0, c.currentTime, 0.02);
  };
}

/** The ringback tone while an outgoing call connects: 425 Hz, a second on and four off, until stopped. */
export function ringback(): () => void {
  const c = audio();
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(c.destination);
  const o = c.createOscillator();
  o.frequency.value = 425;
  o.connect(gain);
  o.start();
  let on = false;
  let timer: ReturnType<typeof setTimeout>;
  const flip = () => {
    on = !on;
    gain.gain.setTargetAtTime(on ? 0.12 : 0, c.currentTime, 0.01);
    timer = setTimeout(flip, on ? 1000 : 4000);
  };
  flip();

  return () => {
    clearTimeout(timer);
    gain.gain.setTargetAtTime(0, c.currentTime, 0.01);
    o.stop(c.currentTime + 0.05);
  };
}
