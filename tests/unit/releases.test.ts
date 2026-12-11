import { describe, expect, it } from "vitest";
import { HELP } from "@/lib/editor/help";
import { allItems, LATEST_VERSION, RELEASES } from "@/lib/releases";

describe("release notes", () => {
  it("item ids are unique and every 'Show me' points at a real feature", () => {
    const ids = allItems().map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const it of allItems()) {
      if (it.help && it.help !== "ask") expect(HELP.some((h) => h.id === it.help), it.help).toBe(true);
      expect(it.test.length).toBeGreaterThan(0);
    }
  });
  it("newest first", () => {
    const n = RELEASES.map((r) => Number(r.version.split(".")[2]));
    expect([...n].sort((a, b) => b - a)).toEqual(n);
    expect(LATEST_VERSION).toBe(RELEASES[0].version);
  });
});
