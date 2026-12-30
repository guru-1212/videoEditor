"use client";
/** Files of an "AI Talk" reel: listening to a recording, and making the still picture for the reel's shape. */
import { edgeColor, framePicture, type PictureSource } from "@/lib/engine/ai-talk-draw";
import type { AiTalkLook, AiTalkVoice, AspectRatio, Asset } from "@/lib/engine/types";
import { frameSize } from "@/lib/engine/types";
import { api, fileUrl, uploadFile } from "./api";
import { hearRecording } from "./captions";
import { browserFactory } from "./preview";

/** The picture that comes with the template (public/talk). */
const OWN_PICTURE = "/talk/ai-talk.jpg";

/** Wait until a new file has been looked at (its length, its size). */
export async function whenReady(id: string, seconds = 90): Promise<Asset> {
  for (let i = 0; i < seconds * 2; i++) {
    const [a] = await api.listAssets([id]);
    if (!a) throw new Error("The file is gone.");
    if (a.status === "ready") return a;
    if (a.status === "error") throw new Error(a.error || "This file couldn't be read.");
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("This file takes too long to read.");
}

/** Listen to a recording. Throws a readable message when nobody is heard in it. */
export async function listenTo(asset: Asset): Promise<{ voice: AiTalkVoice; sure: boolean }> {
  const heard = await hearRecording(asset);
  if (!heard.parts.length) throw new Error("No voice is heard in this recording. If it is a screen recording, record it again with sound.");
  return { voice: { assetId: asset.id, who: "both", level: heard.level, parts: heard.parts, marked: false }, sure: heard.sure };
}

async function loadPicture(url: string): Promise<PictureSource> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error("The picture couldn't be opened.");
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight };
}

/** Where the ball goes and what it hides, for this picture. */
export type PictureLook = Pick<AiTalkLook, "x" | "y" | "size">;

const LABEL: Record<AspectRatio, string> = { "9:16": "tall", "16:9": "wide", "1:1": "square", "4:5": "portrait" };

/** The still picture in the reel's shape, saved to the library. `sources`: the user's one or two pictures (none = the template's). */
export async function makePicture(sources: Asset[], shape: AspectRatio): Promise<{ asset: Asset; look: PictureLook }> {
  const pictures = await Promise.all(sources.length ? sources.map((a) => loadPicture(fileUrl(a.files.master ?? a.files.preview ?? a.files.original))) : [loadPicture(OWN_PICTURE)]);
  const { width, height } = frameSize(shape, 1080);
  const target = browserFactory(width, height);
  const look = framePicture(target, pictures, edgeColor(pictures[0], browserFactory(48, 32)), browserFactory);
  const name = `${sources.length ? "My AI picture" : "AI Talk picture"} (${LABEL[shape]}).jpg`;
  if (!sources.length) {
    // The template's own picture is the same every time: one copy in the library is enough.
    const same = (await api.listAssets()).find((a) => a.kind === "image" && a.name === name && a.status === "ready" && a.width === width && a.height === height);
    if (same) return { asset: same, look };
  }
  const blob = await new Promise<Blob | null>((r) => (target.canvas as HTMLCanvasElement).toBlob(r, "image/jpeg", 0.94));
  if (!blob) throw new Error("The picture couldn't be made.");
  const up = await uploadFile(new File([blob], name, { type: "image/jpeg" })).promise;
  return { asset: await whenReady(up.id), look };
}
