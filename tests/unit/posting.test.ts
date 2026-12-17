import { describe, expect, it } from "vitest";
import { howItPosts, PLATFORMS, sendsItself, toLocalInput, videoWarnings } from "@/lib/client/posting";

const none = { youtube: false, facebook: "", instagram: "" };
const all = { youtube: true, facebook: "My Page", instagram: "me" };

describe("posting", () => {
  it("offers the four apps", () => {
    expect(PLATFORMS.map((p) => p.id)).toEqual(["facebook", "youtube", "whatsapp", "instagram"]);
  });

  it("only connected apps post by themselves, and WhatsApp never does", () => {
    for (const p of PLATFORMS) expect(sendsItself(p.id, none)).toBe(false);
    expect(PLATFORMS.filter((p) => sendsItself(p.id, all)).map((p) => p.id)).toEqual(["facebook", "youtube", "instagram"]);
    expect(howItPosts("whatsapp", all)).toMatch(/press send/);
    expect(howItPosts("instagram", all)).toMatch(/must be on/);
    expect(howItPosts("youtube", none)).toMatch(/Not connected/);
  });

  it("warns only about the ticked apps", () => {
    const long = { duration: 120, width: 1080, height: 1920 };
    expect(videoWarnings(["instagram"], long)).toEqual([]);
    expect(videoWarnings(["whatsapp", "facebook"], long)).toHaveLength(2);
    expect(videoWarnings(["youtube"], { duration: 200, width: 1920, height: 1080 })).toHaveLength(2);
    expect(videoWarnings(["facebook"], { duration: 15, width: 1080, height: 1920 })).toEqual([]);
  });

  it("shows a time in the phone's own time zone", () => {
    const at = new Date(2027, 0, 5, 9, 7).getTime();
    expect(toLocalInput(at)).toBe("2027-01-05T09:07");
  });
});
