/**
 * "Download" in the phone build. Inside the Android app the file is streamed to the app, which
 * saves it to the gallery (Movies/Reel Studio) or, for other files, to Downloads/Reel Studio; in a
 * normal browser it's a regular download.
 */
import { androidBridge } from "./mode";
import { readFile, prepareUrls, urlFor } from "./opfs";

// Bigger pieces mean fewer trips through the app bridge (each one has a fixed cost).
const CHUNK = 2 * 1024 * 1024;

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Saves a stored file. Resolves with a short message for the user. */
export async function saveToDevice(key: string, onProgress?: (f: number) => void): Promise<string> {
  const name = key.split("/").pop() || "reel.mp4";
  if (!androidBridge()) {
    await prepareUrls([key]);
    download(urlFor(key), name);
    return "Download started";
  }
  const file = await readFile(key);
  if (!file) throw new Error("The exported file is missing");
  return saveBlob(file, name, file.type || "video/mp4", onProgress);
}

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Saves any file to the phone. In the Android app videos go to the gallery (Movies/Reel Studio)
 * and other files to Downloads/Reel Studio; in a browser it's a download.
 */
export async function saveBlob(blob: Blob, name: string, mime: string, onProgress?: (f: number) => void): Promise<string> {
  const bridge = androidBridge();
  if (!bridge) {
    const url = URL.createObjectURL(blob);
    download(url, name);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return "Download started";
  }
  // The phone's own reason, when the app around the page can tell it.
  const why = () => bridge.saveError?.() ?? "";
  const id = bridge.saveStart(name, mime);
  if (!id) throw new Error(why() || "The phone refused to save the file");
  try {
    for (let o = 0; o < blob.size; o += CHUNK) {
      const bytes = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
      bridge.saveChunk(id, base64(bytes));
      onProgress?.(Math.min(1, (o + CHUNK) / blob.size));
    }
    const place = bridge.saveFinish(id);
    if (!place && why()) throw new Error(why());
    return place || (mime.startsWith("video/") ? "Saved to your gallery" : "Saved to Downloads");
  } catch (e) {
    bridge.saveAbort(id);
    throw why() ? new Error(why()) : e;
  }
}
