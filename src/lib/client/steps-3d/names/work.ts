/** Long work in small pieces: all at once for the export, a little for each picture while the user looks on. Both give the same. */
export type Work<R> = Generator<void, R, void>;

/** All of it now. */
export function finish<R>(w: Work<R>): R {
  for (;;) {
    const step = w.next();
    if (step.done) return step.value;
  }
}

/** Goes on for about `ms` milliseconds: the result, or null when there is more to do. */
export function goOn<R>(w: Work<R>, ms: number): { value: R } | null {
  const end = performance.now() + ms;
  do {
    const step = w.next();
    if (step.done) return step;
  } while (performance.now() < end);
  return null;
}

/** In pieces of about `ms`, with a pause after each, so the app stays quick. Rejects when `stop` says so. */
export async function slowly<R>(w: Work<R>, ms = 6, stop?: AbortSignal): Promise<R> {
  for (;;) {
    stop?.throwIfAborted();
    const done = goOn(w, ms);
    if (done) return done.value;
    await new Promise((r) => setTimeout(r));
  }
}
