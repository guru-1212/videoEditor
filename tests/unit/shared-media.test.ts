import { afterEach, describe, expect, it } from "vitest";
import { describeShared, sharedIdFromUrl, sharedStatus, withShared } from "@/lib/client/shared-media";

const g = globalThis as unknown as { window?: unknown };

afterEach(() => {
  delete g.window;
});

describe("photos and videos shared from the gallery", () => {
  it("says what came in", () => {
    expect(describeShared([{ mime: "image/jpeg" }, { mime: "image/png" }, { mime: "video/mp4" }])).toBe("2 photos and 1 video");
    expect(describeShared([{ mime: "video/mp4" }, { mime: "video/quicktime" }])).toBe("2 videos");
    expect(describeShared([{ mime: "image/heic" }])).toBe("1 photo");
  });

  it("adds the batch to editor addresses with or without a query", () => {
    expect(withShared("/editor/open?id=prj_1", "abc123def456")).toBe("/editor/open?id=prj_1&shared=abc123def456");
    expect(withShared("/editor/prj_1", "abc123def456")).toBe("/editor/prj_1?shared=abc123def456");
  });

  it("only takes a plain batch id from the address", () => {
    g.window = { location: { search: "?shared=abc123def456" } };
    expect(sharedIdFromUrl()).toBe("abc123def456");
    g.window = { location: { search: "?shared=../../etc" } };
    expect(sharedIdFromUrl()).toBeNull();
    g.window = { location: { search: "" } };
    expect(sharedIdFromUrl()).toBeNull();
  });

  it("reads the app's status and keeps only files it serves", () => {
    g.window = {
      ReelStudioAndroid: {
        sharedStatus: () =>
          JSON.stringify({
            status: "done",
            total: 3,
            copied: 2,
            skipped: 1,
            files: [
              { path: "/shared/abc/0-a.jpg", name: "0-a.jpg", mime: "image/jpeg" },
              { path: "https://elsewhere.example/x.mp4", name: "x.mp4", mime: "video/mp4" },
            ],
          }),
      },
    };
    const s = sharedStatus("abc");
    expect(s.status).toBe("done");
    expect(s.skipped).toBe(1);
    expect(s.files.map((f) => f.path)).toEqual(["/shared/abc/0-a.jpg"]);
  });

  it("explains itself outside the Android app or on bad answers", () => {
    expect(sharedStatus("abc").status).toBe("error");
    g.window = { ReelStudioAndroid: { sharedStatus: () => "not json" } };
    expect(sharedStatus("abc").status).toBe("error");
  });
});
