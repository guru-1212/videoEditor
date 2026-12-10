import { describe, expect, it } from "vitest";
import { buildTar, projectAssetIds, readTar, tarHeader } from "@/lib/local/backup";
import { makeClip, TRACK_IDS } from "@/lib/engine/project";
import { fakeProject } from "../fixtures";

describe("backup file (tar)", () => {
  it("round-trips files of any size, keeping names and bytes", async () => {
    const big = new Uint8Array(70_000).map((_, i) => (i * 31) % 251);
    const tar = buildTar([
      { name: "reel-studio-backup.json", data: new Blob(['{"a":1}']) },
      { name: "assets/ast_1/original.mp4", data: new Blob([big]) },
      { name: "assets/ast_1/empty.bin", data: new Blob([]) },
      { name: "assets/ast_2/thumb.jpg", data: new Blob([new Uint8Array(512).fill(7)]) },
    ]);
    expect(tar.size % 512).toBe(0);
    const files = await readTar(tar);
    expect(files.map((f) => [f.name, f.data.size])).toEqual([
      ["reel-studio-backup.json", 7],
      ["assets/ast_1/original.mp4", 70_000],
      ["assets/ast_1/empty.bin", 0],
      ["assets/ast_2/thumb.jpg", 512],
    ]);
    expect(await files[0].data.text()).toBe('{"a":1}');
    expect(new Uint8Array(await files[1].data.arrayBuffer())).toEqual(big);
  });

  it("writes standard ustar headers (checksum, octal size)", () => {
    const h = tarHeader("a.txt", 1234, 0);
    const field = (at: number, len: number) => new TextDecoder().decode(h.subarray(at, at + len)).split("\0")[0];
    expect(field(257, 6)).toBe("ustar");
    expect(parseInt(field(124, 12), 8)).toBe(1234);
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
    expect(parseInt(field(148, 8), 8)).toBe(sum);
  });

  it("rejects files that aren't backups, and damaged ones", async () => {
    await expect(readTar(new Blob([new Uint8Array(2048).fill(65)]))).rejects.toThrow(/isn't a Reel Studio backup/);
    const tar = new Uint8Array(await buildTar([{ name: "x", data: new Blob(["hello"]) }]).arrayBuffer());
    tar[10] ^= 1;
    await expect(readTar(new Blob([tar]))).rejects.toThrow(/damaged/);
    const cut = buildTar([{ name: "x", data: new Blob([new Uint8Array(5000)]) }]).slice(0, 1500);
    await expect(readTar(cut)).rejects.toThrow(/incomplete/);
  });

  it("includes every asset the project uses: media, song, clips and saved versions", () => {
    const { project } = fakeProject();
    project.media = [{ assetId: "ast_a", selected: true }];
    project.audioAssetId = "ast_song";
    project.clips = [makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: "ast_b", start: 0, duration: 1 })];
    project.versions = [{ id: "v", name: "v", createdAt: "", generation: null, tracks: [], clips: [makeClip({ trackId: TRACK_IDS.main, type: "media", assetId: "ast_c", start: 0, duration: 1 })] }];
    expect(projectAssetIds(project).sort()).toEqual(["ast_a", "ast_b", "ast_c", "ast_song"]);
  });
});
