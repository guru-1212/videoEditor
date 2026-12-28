/**
 * The cleaned sound of a talking video (phone build): kept next to the video as `voice.wav`. The
 * video itself isn't touched, so turning the cleaning off is instant and always possible.
 */
import { encodeWav } from "@/lib/client/extract-audio";
import type { Asset } from "@/lib/engine/types";
import { decodeAudio, monoOf } from "../media";
import { prepareUrls, readFile, readJson, writeFile, writeJson } from "../opfs";
import { cleanVoice } from "./clean";

const RATE = 48000;
const MAX_BYTES = 600 * 1024 * 1024;

/** Makes the cleaned sound and returns the asset with it. */
export async function makeCleanVoice(asset: Asset, onProgress: (f: number) => void = () => {}): Promise<Asset> {
  const file = await readFile(asset.files.original);
  if (!file) throw new Error("The video file is missing");
  if (file.size > MAX_BYTES) throw new Error("the video is too big for this phone");
  const samples = monoOf(await decodeAudio(file, RATE, 1));
  const out = await inBackground(samples, onProgress);
  const key = `assets/${asset.id}/voice.wav`;
  await writeFile(key, encodeWav({ numberOfChannels: 1, sampleRate: RATE, length: out.length, getChannelData: () => out }));
  // As it is now: its name or its thumbnail may have changed meanwhile.
  const fresh = (await readJson<Asset>(`assets/${asset.id}/asset.json`)) ?? asset;
  const next: Asset = { ...fresh, files: { ...fresh.files, voice: key } };
  await writeJson(`assets/${asset.id}/asset.json`, next);
  await prepareUrls([key]);
  return next;
}

/** In a worker, so the screen doesn't freeze; in the page when there is none. */
function inBackground(samples: Float32Array, onProgress: (f: number) => void): Promise<Float32Array> {
  const here = () => cleanVoice(samples, RATE, onProgress);
  let w: Worker;
  try {
    w = new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
  } catch {
    return Promise.resolve().then(here);
  }
  return new Promise((resolve, reject) => {
    const end = (fn: () => void) => {
      w.terminate();
      fn();
    };
    w.onmessage = (e: MessageEvent<{ type: "progress"; f: number } | { type: "done"; out: Float32Array } | { type: "error"; error: string }>) => {
      const m = e.data;
      if (m.type === "progress") onProgress(m.f);
      else if (m.type === "done") end(() => resolve(m.out));
      else end(() => reject(new Error(m.error)));
    };
    w.onerror = (e) => {
      e.preventDefault();
      end(() => Promise.resolve().then(here).then(resolve, reject));
    };
    w.postMessage({ samples, rate: RATE });
  });
}
