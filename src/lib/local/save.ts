/**
 * "Download" in the phone build. Inside the Android app the file is streamed to the app, which
 * saves it to the gallery (Movies/Reel Studio); in a normal browser it's a regular download.
 */
import { androidBridge } from "./mode";
import { readFile, prepareUrls, urlFor } from "./opfs";

const CHUNK = 512 * 1024;

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Saves a stored file. Resolves with a short message for the user. */
export async function saveToDevice(key: string, onProgress?: (f: number) => void): Promise<string> {
  const name = key.split("/").pop() || "reel.mp4";
  const bridge = androidBridge();
  if (!bridge) {
    await prepareUrls([key]);
    const a = document.createElement("a");
    a.href = urlFor(key);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return "Download started";
  }
  const file = await readFile(key);
  if (!file) throw new Error("The exported file is missing");
  const id = bridge.saveStart(name, file.type || "video/mp4");
  if (!id) throw new Error("The phone refused to save the file");
  try {
    for (let o = 0; o < file.size; o += CHUNK) {
      const bytes = new Uint8Array(await file.slice(o, o + CHUNK).arrayBuffer());
      bridge.saveChunk(id, base64(bytes));
      onProgress?.(Math.min(1, (o + CHUNK) / file.size));
    }
    return bridge.saveFinish(id) || "Saved to your gallery";
  } catch (e) {
    bridge.saveAbort(id);
    throw e;
  }
}
