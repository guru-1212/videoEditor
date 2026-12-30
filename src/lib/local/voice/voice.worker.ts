/// <reference lib="webworker" />
import { denoise } from "./deepfilter";
import { finishVoice, type Finished } from "./finish";

export type VoiceJob =
  | { type: "denoise"; samples: Float32Array; module: WebAssembly.Module; model: Uint8Array }
  /** `denoised`: the noise is gone already; only the tone and the loudness are left to do. */
  | { type: "finish"; samples: Float32Array; rate: number; denoised: boolean };

export type VoiceAnswer = { type: "progress"; f: number } | ({ type: "done" } & Partial<Finished> & { out: Float32Array }) | { type: "error"; error: string };

self.onmessage = (e: MessageEvent<VoiceJob>) => {
  const answer = (m: VoiceAnswer, transfer: Transferable[] = []) => self.postMessage(m, { transfer });
  try {
    const job = e.data;
    const progress = (f: number) => answer({ type: "progress", f });
    const done: Partial<Finished> & { out: Float32Array } = job.type === "denoise" ? { out: denoise(job.module, job.model, job.samples, progress) } : finishVoice(job.samples, job.rate, job.denoised, progress);
    answer({ type: "done", ...done }, [done.out.buffer]);
  } catch (err) {
    answer({ type: "error", error: (err as Error)?.message || String(err) });
  }
};
