import assert from "node:assert/strict";
import { test } from "node:test";
import { Track } from "./recording.ts";

const RATE = 1000; // 1 sample per ms, so offsets read as milliseconds
const CHUNK = 20;
const T0 = 1_000_000;

/**
 * A tap's chunks: chunk i holds the samples i*CHUNK..(i+1)*CHUNK-1 of a ramp, numbered
 * from 1 so silence (0) stands out. `taken(i)` is when its first sample was taken, and
 * `late(i)` how much later the page got it.
 */
function record(count: number, late: (i: number) => number, taken = (i: number) => T0 + i * CHUNK): Track {
  const track = new Track(RATE);
  for (let i = 0; i < count; i++) {
    const samples = Float32Array.from({ length: CHUNK }, (_, k) => i * CHUNK + k + 1);
    track.add(samples, taken(i) + late(i));
  }
  return track;
}

const ramp = (n: number) => Float32Array.from({ length: n }, (_, k) => k + 1);

test("chunks that arrive with jitter follow one another, from the earliest start", () => {
  const track = record(50, (i) => [3, 7, 1, 9, 4][i % 5]!);
  assert.equal(track.startedAt, T0 + 1);
  assert.deepEqual(track.render(RATE), ramp(50 * CHUNK));
});

test("a busy page delays some chunks together: no gap, no shift", () => {
  // Chunks 10 to 24 reach the page together, 300 ms after chunk 10 was taken.
  const track = record(50, (i) => (i >= 10 && i < 25 ? T0 + 10 * CHUNK + 300 - (T0 + i * CHUNK) : 2));
  assert.equal(track.startedAt, T0 + 2);
  assert.deepEqual(track.render(RATE), ramp(50 * CHUNK));
});

test("a busy page right at the start doesn't move the track", () => {
  const track = record(50, (i) => (i < 5 ? 5 * CHUNK + 200 - i * CHUNK : 1));
  assert.equal(track.startedAt, T0 + 1);
  assert.deepEqual(track.render(RATE), ramp(50 * CHUNK));
});

test("audio not recorded leaves silence where it was", () => {
  // 500 ms not recorded after chunk 20.
  const track = record(40, (i) => i % 3, (i) => T0 + i * CHUNK + (i >= 20 ? 500 : 0));
  const out = track.render(RATE);
  assert.equal(out.length, 40 * CHUNK + 500);
  assert.deepEqual(out.subarray(0, 20 * CHUNK), ramp(20 * CHUNK));
  assert.ok(out.subarray(20 * CHUNK, 20 * CHUNK + 500).every((v) => v === 0));
  assert.equal(out[20 * CHUNK + 500], 20 * CHUNK + 1);
});

test("a gap within GAP_MS is closed up", () => {
  const track = record(40, () => 0, (i) => T0 + i * CHUNK + (i >= 20 ? 10 : 0));
  assert.deepEqual(track.render(RATE), ramp(40 * CHUNK));
});

test("peaks: the lowest and highest sample of each bucket of a window, silence as 0", () => {
  // 1 s of audio at 1000 Hz: 0.5 for the first half, -0.25 for the second.
  const track = new Track(RATE);
  for (let i = 0; i < 50; i++) track.add(Float32Array.from({ length: CHUNK }, () => (i < 25 ? 0.5 : -0.25)), T0 + i * CHUNK);
  const { min, max } = track.peaks(T0 - 1000, T0 + 1000, 4); // four buckets of 500 ms
  assert.deepEqual(Array.from(max), [0, 0, 0.5, 0]);
  assert.deepEqual(Array.from(min), [0, 0, 0, -0.25]);
  // A shift moves the audio along the window.
  const shifted = track.peaks(T0 - 1000, T0 + 1000, 4, -500);
  assert.deepEqual(Array.from(shifted.max), [0, 0.5, 0, 0]);
});

test("peaks: zoomed in, the samples themselves; past one sample a pixel, a line through them", () => {
  // A ramp, 1 sample a millisecond.
  const track = record(5, () => 0);
  const fine = track.peaks(T0, T0 + 20, 10); // 2 samples a bucket
  assert.equal(fine.line, undefined);
  assert.deepEqual(Array.from(fine.max), [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  const line = track.peaks(T0, T0 + 4, 8); // half a sample a bucket
  assert.equal(line.line, true);
  // Each bucket's middle, interpolated: 0.25 ms → between samples 1 and 2.
  assert.deepEqual(Array.from(line.max), [1.25, 1.75, 2.25, 2.75, 3.25, 3.75, 4.25, 4.75]);
  // No audio before the track: NaN, for a gap in the line.
  assert.ok(Number.isNaN(track.peaks(T0 - 10, T0 - 6, 8).max[0]));
});
