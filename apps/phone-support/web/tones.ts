// Phone tones, synthesized: the North American ringback while dialing, a
// ringtone for the incoming callback, and keypad (DTMF) beeps.
let ctx: AudioContext | null = null;
const audio = () => (ctx ??= new AudioContext());

type Stop = () => void;

/** Two tones together, in an on/off cadence, until stopped. */
function cadence(freqs: [number, number], onMs: number, offMs: number, volume: number): Stop {
  const c = audio();
  void c.resume();
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(c.destination);
  const oscillators = freqs.map((f) => {
    const o = c.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start();

    return o;
  });
  let on = false;
  const flip = () => {
    on = !on;
    gain.gain.setTargetAtTime(on ? volume : 0, c.currentTime, 0.01);
    timer = setTimeout(flip, on ? onMs : offMs);
  };
  let timer = setTimeout(flip, 0);

  return () => {
    clearTimeout(timer);
    gain.gain.setTargetAtTime(0, c.currentTime, 0.01);
    for (const o of oscillators) {
      o.stop(c.currentTime + 0.05);
    }
  };
}

export const ringback = () => cadence([440, 480], 2000, 4000, 0.08);
export const ringtone = () => cadence([480, 620], 1000, 1500, 0.12);
