import { isCancelRequested, saveJob } from "../src/lib/server/store";
import type { Job } from "../src/lib/engine/types";

export class CancelError extends Error {
  constructor() {
    super("Canceled");
  }
}

export interface JobContext {
  job: Job;
  /** Report progress (0..1). Writes are throttled. */
  update(progress: number, message?: string, eta?: number | null): Promise<void>;
  /** Throws CancelError if the user asked to cancel. */
  checkCancel(): void;
  signal: AbortSignal;
  result(r: Record<string, unknown>): void;
  log(...args: unknown[]): void;
}

export function createContext(job: Job): { ctx: JobContext; flush: () => Promise<void>; dispose: () => void; getResult: () => Record<string, unknown> | undefined } {
  const ac = new AbortController();
  let lastWrite = 0;
  let pending: Promise<void> = Promise.resolve();
  let result: Record<string, unknown> | undefined;
  const poll = setInterval(() => {
    if (isCancelRequested(job.id)) ac.abort();
  }, 400);

  const write = () => {
    pending = pending.then(() => saveJob({ ...job })).catch(() => undefined);
    return pending;
  };

  const ctx: JobContext = {
    job,
    signal: ac.signal,
    async update(progress, message, eta) {
      job.progress = Math.max(0, Math.min(1, progress));
      if (message) job.message = message;
      if (eta !== undefined) job.eta = eta;
      const now = Date.now();
      if (now - lastWrite > 300 || progress >= 1) {
        lastWrite = now;
        await write();
      }
    },
    checkCancel() {
      if (ac.signal.aborted || isCancelRequested(job.id)) throw new CancelError();
    },
    result(r) {
      result = r;
    },
    log(...args) {
      console.log(`[${job.type}:${job.id.slice(-6)}]`, ...args);
    },
  };
  return {
    ctx,
    flush: () => pending,
    dispose: () => clearInterval(poll),
    getResult: () => result,
  };
}
