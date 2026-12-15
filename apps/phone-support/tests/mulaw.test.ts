import assert from "node:assert/strict";
import { test } from "node:test";
import { mulawToPcm, pcmToMulaw } from "../server/mulaw.ts";

const pcm = (samples: number[]) => {
  const b = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => b.writeInt16LE(s, i * 2));

  return b;
};

test("silence is 0xFF on the line and comes back as silence", () => {
  const line = pcmToMulaw(pcm([0, 0, 0]));
  assert.deepEqual([...line], [0xff, 0xff, 0xff]);
  assert.deepEqual([...new Int16Array(mulawToPcm(line).buffer.slice(0))], [0, 0, 0]);
});

test("known G.711 code points", () => {
  assert.deepEqual([...pcmToMulaw(pcm([32767, -32768]))], [0x80, 0x00]);
});

test("a round trip stays within μ-law's step size (about 3% of the level)", () => {
  const samples = [100, -100, 1000, -1000, 8000, -8000, 20000, -20000, 32000];
  const back = mulawToPcm(pcmToMulaw(pcm(samples)));
  samples.forEach((s, i) => {
    const got = back.readInt16LE(i * 2);
    assert.ok(Math.abs(got - s) <= Math.max(16, Math.abs(s) * 0.035), `${s} came back as ${got}`);
    assert.equal(Math.sign(got), Math.sign(s));
  });
});

test("one byte per sample: 40 ms at 8 kHz is 320 bytes", () => {
  assert.equal(pcmToMulaw(Buffer.alloc(640)).length, 320);
  assert.equal(mulawToPcm(Buffer.alloc(320)).length, 640);
});
