import { describe, expect, it } from "vitest";
import { HELP, searchHelp } from "@/lib/editor/help";

const top = (q: string) => searchHelp(q)[0]?.id;

describe("Ask Reel Studio search", () => {
  it("finds features from plain words", () => {
    expect(top("shake whole photo")).toBe("clip-shake");
    expect(top("how do i add text")).toBe("text");
    expect(top("save video")).toBe("export");
    expect(top("use photo two times")).toBe("use-times");
    expect(top("fill missing beats")).toBe("fill-beats");
    expect(top("watermark")).toBe("watermark");
    expect(top("change song")).toBe("music");
    expect(top("drum roll")).toBe("buildups");
    expect(top("crop photo")).toBe("crop");
    expect(top("copy from left")).toBe("copy-left");
  });

  it("understands typos and Hinglish words", () => {
    expect(top("shak foto")).toBe("clip-shake");
    expect(top("photo hilao")).toBe("clip-shake");
    expect(top("gaana badlo")).toBe("music");
    expect(top("naam likho")).toBe("watermark");
    expect(top("watermrk")).toBe("watermark");
    expect(top("transision")).toBe("transition");
  });

  it("returns nothing for nonsense and every entry has a place to go", () => {
    expect(searchHelp("qwxz")).toEqual([]);
    expect(searchHelp("   ")).toEqual([]);
    for (const h of HELP) expect(h.go.page || h.go.target || h.go.left || h.go.inspector || h.act || h.go.panel).toBeTruthy();
    expect(new Set(HELP.map((h) => h.id)).size).toBe(HELP.length);
  });
});
