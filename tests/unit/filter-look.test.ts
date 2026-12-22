import { describe, expect, it } from "vitest";
import { generateReel } from "@/lib/engine/generator";
import { TRACK_IDS } from "@/lib/engine/project";
import { fakeProject } from "../fixtures";

/** The whole-reel colour layer a generated reel gets (its filter). */
const gradeLook = (res: ReturnType<typeof generateReel>) => res.clips.find((c) => c.trackId === TRACK_IDS.grade && c.fx?.kind === "adjust")?.fx?.look ?? "none";
const run = (look?: "auto" | "vintage" | "none") => {
  const { project, assets } = fakeProject();
  if (look) project.style.look = look;
  return generateReel(project, assets, { seed: "filter-1", styleId: "cinematic", mode: "full" });
};

describe("the filter picked in the guided setup", () => {
  it("is the reel's colour layer when the user picked one", () => {
    expect(gradeLook(run("vintage"))).toBe("vintage");
  });

  it("“Original” means no filter, whatever the style likes", () => {
    expect(gradeLook(run("none"))).toBe("none");
  });

  it("Auto (or nothing picked) leaves it to the style, the same as before", () => {
    expect(gradeLook(run("auto"))).toBe(gradeLook(run()));
  });
});
