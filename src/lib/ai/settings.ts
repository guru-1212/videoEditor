/**
 * The AI editor's key, kept on this device only (never in the app's code or the APK). A key server
 * address can be used instead, so a shared key never has to reach the phone.
 */
const KEY = "reel-ai-key";
const SERVER = "reel-ai-server";

const read = (k: string) => (typeof localStorage === "undefined" ? "" : (localStorage.getItem(k) ?? ""));
const write = (k: string, v: string) => {
  if (typeof localStorage === "undefined") return;
  if (v) localStorage.setItem(k, v);
  else localStorage.removeItem(k);
};

export const aiKey = () => read(KEY);
export const aiServer = () => read(SERVER);
export const saveAiKey = (v: string) => write(KEY, v);
export const saveAiServer = (v: string) => write(SERVER, v.replace(/\/+$/, ""));
