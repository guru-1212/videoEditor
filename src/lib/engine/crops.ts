import type { CropId, CropSpec } from "./types";

/**
 * Parts of a photo to show when it is used again, so a reel with few photos still looks like
 * many shots. Positive x shows the left part (the picture moves right), positive y the top.
 * Each shift stays inside the extra zoom, so no edge ever shows.
 */
export const CROPS: Record<CropId, { label: string; zoom: number; x: number; y: number }> = {
  closeUp: { label: "Close-up", zoom: 1.45, x: 0, y: 0 },
  left: { label: "Left part", zoom: 1.4, x: 0.13, y: 0 },
  right: { label: "Right part", zoom: 1.4, x: -0.13, y: 0 },
  top: { label: "Top part", zoom: 1.4, x: 0, y: 0.13 },
  bottom: { label: "Bottom part", zoom: 1.4, x: 0, y: -0.13 },
  frame: { label: "My frame", zoom: 1, x: 0, y: 0 },
};

/** The ready-made parts ("frame" is the user's own, from the Cut step). */
export const CROP_IDS = (Object.keys(CROPS) as CropId[]).filter((id) => id !== "frame");

export function cropSpec(id: CropId): CropSpec {
  const c = CROPS[id];
  return { id, zoom: c.zoom, x: c.x, y: c.y };
}
