"use client";
/**
 * Finds people and their body points in a picture, on the phone, with Google's MediaPipe Pose
 * Landmarker "lite" (Apache-2.0, carried by the app: works offline). Used to describe what a
 * shot shows (engine/shot-look.ts): a reference reel's shots and the user's own footage.
 */
import { subjectSample, type PosePoint, type SubjectSample } from "@/lib/engine/shot-look";
import { mpBlob, mpVision } from "./mediapipe";

interface PoseResult {
  landmarks?: { x: number; y: number; visibility?: number }[][];
}
interface Landmarker {
  detect(image: TexImageSource): PoseResult;
  close(): void;
}

let pose: Landmarker | null = null;
let loading: Promise<boolean> | null = null;

/** Load the pose finder once. Resolves true when ready, false when it can't run here. */
export function loadPose(): Promise<boolean> {
  if (pose) return Promise.resolve(true);
  if (loading) return loading;
  loading = (async () => {
    try {
      const [model, { module, fileset }] = await Promise.all([mpBlob("pose"), mpVision()]);
      pose = (await module.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: new Uint8Array(await model.arrayBuffer()), delegate: "CPU" },
        runningMode: "IMAGE",
        // A few people: the gym mirror and the people behind are told apart from the subject.
        numPoses: 3,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
      })) as Landmarker;
      return true;
    } catch (e) {
      console.warn("[pose] not available", e);
      loading = null;
      return false;
    }
  })();
  return loading;
}

export const poseReady = () => !!pose;

/** The pose finder looks at a small picture (it works at 256 px anyway): quicker to hand over. */
const SIDE = 320;
let canvas: HTMLCanvasElement | null = null;

/** Everyone the pose finder sees in the picture (empty: nobody, or it isn't loaded). */
export function findPeople(image: CanvasImageSource, width: number, height: number): PosePoint[][] {
  if (!pose || !(width > 0) || !(height > 0)) return [];
  try {
    const k = Math.min(1, SIDE / Math.max(width, height));
    canvas ??= document.createElement("canvas");
    canvas.width = Math.max(16, Math.round(width * k));
    canvas.height = Math.max(16, Math.round(height * k));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const r = pose.detect(canvas);
    return (r.landmarks ?? []).map((list) => list.map((p) => ({ x: p.x, y: p.y, v: p.visibility ?? 1 })));
  } catch (e) {
    console.warn("[pose]", e);
    return [];
  }
}

/** The main person at media time `t` in this picture (following on from `prev`). */
export function sampleAt(t: number, image: CanvasImageSource, width: number, height: number, prev?: SubjectSample | null): SubjectSample {
  return subjectSample(t, findPeople(image, width, height), prev);
}
