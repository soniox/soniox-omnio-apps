// How far the world's assets have loaded, for the loading screen. Every load
// the world starts goes through `trackLoad`, weighted by about its size in kB,
// so the bar moves with the bytes rather than the file count.
type Listener = (fraction: number) => void;

let total = 0;
let done = 0;
const listeners = new Set<Listener>();

const notify = () => {
  const f = loadProgress();
  for (const listener of listeners) listener(f);
};

/** Count `job` towards the progress; it is returned unchanged (a failure still rejects it). */
export function trackLoad<T>(job: Promise<T>, weight = 1): Promise<T> {
  total += weight;
  notify();
  job.then(
    () => {
      done += weight;
      notify();
    },
    () => {},
  );
  return job;
}

/** 0..1, the share of the tracked loads that have finished. */
export function loadProgress(): number {
  return total ? done / total : 0;
}

export function onLoadProgress(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
