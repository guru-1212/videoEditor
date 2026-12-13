"use client";
/**
 * The editor opened with &shared=<batch> (photos/videos shared from the gallery, see
 * lib/client/shared-media.ts): import them into this project like picked files.
 */
import { cleanupShared, describeShared, forgetSharedInUrl, sharedFiles, sharedIdFromUrl, waitForShared } from "@/lib/client/shared-media";
import { useEditor } from "@/lib/editor/store";
import { askUsesFor } from "./MediaUses";

export async function importSharedFromUrl(): Promise<void> {
  const id = sharedIdFromUrl();
  if (!id) return;
  // Once only: a reload or Back must not import them again.
  forgetSharedInUrl();
  const S = useEditor.getState;
  const fresh = (S().project?.clips.length ?? 0) === 0;
  try {
    S().notify("Adding the photos and videos from your gallery…");
    const st = await waitForShared(id);
    if (st.status === "error" || !st.files.length) {
      S().notify(st.message || "Couldn't get the shared files. Share them again.", "error");
      return;
    }
    const files = await sharedFiles(st);
    if (!files.length) {
      S().notify("Couldn't open the shared files. Share them again.", "error");
      return;
    }
    const added = await S().upload(files);
    if (!added.length) return; // upload() already said what went wrong
    S().notify(`${describeShared(added.map((a) => ({ mime: `${a.kind}/` })))} added. ${fresh ? "Next: add a song and make the reel." : "They're in Media & style › Media."}`);
    // An existing reel asks how often to use them, like files picked in Media.
    if (!fresh) askUsesFor(added);
  } catch (e) {
    S().notify(`Couldn't add the shared files: ${(e as Error).message}`, "error");
  } finally {
    cleanupShared(id);
  }
}
