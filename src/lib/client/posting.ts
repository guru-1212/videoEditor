/**
 * The Post screen's side of the Android app (see android/…/PostBridge.kt): one reel, sent to the
 * ticked apps at a time. The app keeps the posts and sends them with the screen closed.
 */

export type Platform = "facebook" | "youtube" | "whatsapp" | "instagram";

export const PLATFORMS: { id: Platform; label: string; color: string }[] = [
  { id: "facebook", label: "Facebook", color: "#1877f2" },
  { id: "youtube", label: "YouTube", color: "#ff3b30" },
  { id: "whatsapp", label: "WhatsApp Status", color: "#25d366" },
  { id: "instagram", label: "Instagram", color: "#e1306c" },
];

export const platformLabel = (p: Platform) => PLATFORMS.find((x) => x.id === p)?.label ?? p;

export type TargetState = "waiting" | "sending" | "scheduled" | "posted" | "remind" | "ready" | "opened" | "failed" | "missed";

export interface PostTarget {
  platform: Platform;
  state: TargetState;
  message: string;
}

export interface ScheduledPost {
  id: string;
  title: string;
  caption: string;
  /** Epoch milliseconds. */
  at: number;
  created: number;
  madeForKids: boolean;
  targets: PostTarget[];
}

export interface Accounts {
  youtube: boolean;
  /** The Facebook Page's name, or "" when not connected. */
  facebook: string;
  instagram: string;
}

export interface PostingState {
  accounts: Accounts;
  posts: ScheduledPost[];
  /** "youtube" or "meta" while connecting. */
  busy: string;
  error: string;
  /** The code to type at Google's page while connecting YouTube. */
  code: { code: string; url: string } | null;
  /** Facebook Pages to choose from, when there is more than one. */
  pages: { id: string; name: string; instagram: string }[];
  notifications: boolean;
  exactAlarms: boolean;
}

export interface NewPost {
  title: string;
  caption: string;
  at: number;
  platforms: Platform[];
  madeForKids: boolean;
  /** A video added with [sendVideo] … */
  video?: string;
  /** … or the post being edited, whose video is kept. */
  replaces?: string;
}

interface PostsBridge {
  videoStart(): string;
  videoChunk(id: string, base64: string): void;
  videoFinish(id: string): void;
  create(json: string): string;
  remove(id: string): void;
  retry(id: string, platform: string): void;
  share(id: string, platform: string): string;
  youtubeConnect(clientId: string, clientSecret: string): void;
  metaConnect(appId: string, appSecret: string, token: string): void;
  metaChoose(pageId: string): void;
  disconnect(which: "youtube" | "meta"): void;
  askNotifications(): void;
  openAlarmSettings(): void;
  state(): string;
}

export function postsBridge(): PostsBridge | null {
  return typeof window !== "undefined" ? ((window as unknown as { ReelStudioPosts?: PostsBridge }).ReelStudioPosts ?? null) : null;
}

export function postingState(): PostingState | null {
  const bridge = postsBridge();
  if (!bridge) return null;
  try {
    return JSON.parse(bridge.state()) as PostingState;
  } catch {
    return null;
  }
}

const CHUNK = 512 * 1024;

/** Gives the app its own copy of the video; resolves with its id for [NewPost.video]. */
export async function sendVideo(blob: Blob, onProgress?: (f: number) => void): Promise<string> {
  const bridge = postsBridge();
  if (!bridge) throw new Error("Posting works in the Android app.");
  const id = bridge.videoStart();
  for (let o = 0; o < blob.size; o += CHUNK) {
    const bytes = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    bridge.videoChunk(id, btoa(s));
    onProgress?.(Math.min(1, (o + CHUNK) / blob.size));
  }
  bridge.videoFinish(id);
  return id;
}

/** Whether the app sends this one by itself (WhatsApp never does). */
export function sendsItself(platform: Platform, accounts: Accounts): boolean {
  if (platform === "youtube") return accounts.youtube;
  if (platform === "facebook") return !!accounts.facebook;
  if (platform === "instagram") return !!accounts.instagram;
  return false;
}

/** One line under each tick box: what will happen at the time. */
export function howItPosts(platform: Platform, accounts: Accounts): string {
  if (platform === "whatsapp") return "You get a notification, then press send in WhatsApp";
  if (!sendsItself(platform, accounts)) return "Not connected: you get a notification and press send";
  if (platform === "youtube") return "By itself. Your phone can be off";
  if (platform === "facebook") return `By itself to ${accounts.facebook}. Phone can be off (11 minutes to 29 days ahead)`;
  return `By itself to @${accounts.instagram}. Phone must be on with internet`;
}

/** What a platform may refuse or change about this video. */
export function videoWarnings(platforms: Platform[], video: { duration: number; width: number; height: number }): string[] {
  const out: string[] = [];
  const { duration, width, height } = video;
  if (width > height && height > 0) out.push("This video is wide. Reels, Shorts and Status want a tall 9:16 video.");
  if (platforms.includes("whatsapp") && duration > 60.5) out.push("WhatsApp Status takes up to 60 seconds.");
  if (platforms.includes("facebook") && duration > 0 && (duration < 3 || duration > 90.5)) out.push("Facebook Reels must be 3 to 90 seconds.");
  if (platforms.includes("youtube") && duration > 180.5) out.push("Longer than 3 minutes: YouTube posts it as a normal video, not a Short.");
  return out;
}

/** A Date as the value of <input type="datetime-local"> (local time). */
export function toLocalInput(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
