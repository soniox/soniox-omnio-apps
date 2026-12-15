// G.711 μ-law, the phone line's codec: 8 kHz, one byte per sample. The
// gateway converts the handset's 16-bit PCM to it and back, so what reaches
// Omnio, and what the caller hears, is a real narrowband phone signal.

const BIAS = 0x84;
const CLIP = 32635;

function encodeSample(sample: number): number {
  let s = Math.max(-CLIP, Math.min(CLIP, sample));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) {
    s = -s;
  }
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) {
    exponent--;
  }
  const mantissa = (s >> (exponent + 3)) & 0x0f;

  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

function decodeSample(byte: number): number {
  const u = ~byte & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  const magnitude = (((mantissa << 3) + BIAS) << exponent) - BIAS;

  return sign ? -magnitude : magnitude;
}

const DECODE = Int16Array.from({ length: 256 }, (_, i) => decodeSample(i));

/** 16-bit little-endian PCM → μ-law bytes. */
export function pcmToMulaw(pcm: Buffer): Buffer {
  const out = Buffer.alloc(pcm.length >> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = encodeSample(pcm.readInt16LE(i * 2));
  }

  return out;
}

/** μ-law bytes → 16-bit little-endian PCM. */
export function mulawToPcm(mulaw: Buffer): Buffer {
  const out = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i++) {
    out.writeInt16LE(DECODE[mulaw[i] ?? 0xff] ?? 0, i * 2);
  }

  return out;
}
