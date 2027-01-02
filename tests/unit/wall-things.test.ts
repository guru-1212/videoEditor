/** Names and objects on the wall of the live picture: made between the pictures, shown when ready, and never another reel's. */
import * as T from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { allMade, making, onMade } from "@/lib/client/steps-3d/making";
import type { WallText } from "@/lib/client/steps-3d/names/text";
import { WallThings } from "@/lib/client/steps-3d/names/things";
import { Maker } from "@/lib/client/steps-3d/names/maker";
import type { Work } from "@/lib/client/steps-3d/names/work";
import type { Frame3, Sign3 } from "@/lib/engine/beat-steps-3d";

// The letters themselves need a browser; here a name is an empty group that takes a few pieces of work.
const made = vi.hoisted(() => ({ began: [] as string[], freed: [] as string[] }));
vi.mock("@/lib/client/steps-3d/names/text", () => ({ wallTextWork: (text: string) => fake(text) }));
vi.mock("@/lib/client/steps-3d/names/rich", () => ({ RICH_STYLES: [], richTextWork: (text: string) => fake(text) }));
vi.mock("@/lib/client/steps-3d/names/epic", () => ({
  EPICS: [{ id: "trident" }],
  epicSlow: () => true,
  epicWork: (text: string, _style: string, o: { quick?: boolean }) => fake(`${text}${o.quick ? " quick" : ""}`),
  *epicEarly() {},
}));
function* fake(name: string): Work<WallText> {
  made.began.push(name);
  for (let i = 0; i < 5; i++) yield;
  if (name.startsWith("broken")) throw new Error("no");
  const root = new T.Group();
  root.name = name;
  return { root, width: 1, height: 1, triangles: 0, calls: 0, light() {}, dispose: () => void made.freed.push(name) } as unknown as WallText;
}
vi.stubGlobal("document", { fonts: { load: () => Promise.resolve([]) }, createElement: () => ({ getContext: () => null }) });

const sign = (text: string, style: Sign3["style"] = "metal"): Sign3 => ({ text, style, x: 0, y: 0, w: 1, h: 1, shown: 1, light: 0 });
const frame = (s: Sign3 | null, best = false, art: string[] = []) => ({ sign: s, t: 0, best, art: art.map((key) => ({ key, x: 0, y: 0, size: 1, turn: 0 })) }) as unknown as Frame3;
const seen = (w: WallThings) => w.root.children.filter((c) => c.visible).map((c) => c.name);

describe("Names on the wall of the live picture", () => {
  let wall: WallThings;
  beforeEach(() => {
    wall = new WallThings();
    made.began.length = made.freed.length = 0;
  });
  /** As the preview does it while the reel stands still: one picture, and one more each time something is ready. */
  const still = async (f: Frame3) => {
    let pictures = 0;
    const draw = () => (pictures++, wall.set(f));
    const off = onMade(draw);
    draw();
    await allMade(3000);
    await new Promise((r) => setTimeout(r, 60));
    off();
    return pictures;
  };
  it("a reel that stands still gets it with a few pictures, and then no more are drawn", async () => {
    wall.set(frame(sign("one")));
    expect(seen(wall)).toEqual([]);
    expect(making()).toEqual({ name: true, any: true });
    expect(await still(frame(sign("one")))).toBeLessThan(6);
    expect(seen(wall)).toEqual(["one"]);
    expect(making()).toEqual({ name: false, any: false });
    wall.dispose();
  });
  it("a slow style comes quickly first, then sharp", async () => {
    const shown: string[] = [];
    const off = onMade(() => (wall.set(frame(sign("big", "trident"))), shown.push(...seen(wall))));
    await still(frame(sign("big", "trident")));
    off();
    expect([...new Set(shown)]).toEqual(["big quick", "big"]);
    expect(made.freed).toEqual(["big quick"]);
    wall.dispose();
  });
  it("while a new one is made the one before stays, but never one of another reel", async () => {
    await still(frame(sign("mine")));
    wall.set(frame(sign("mine2")));
    expect(seen(wall)).toEqual(["mine"]);
    wall.forget();
    wall.set(frame(sign("yours")));
    expect(seen(wall)).toEqual([]);
    await still(frame(sign("yours")));
    expect(seen(wall)).toEqual(["yours"]);
    wall.dispose();
  });
  it("in the export it is complete at once, and the live picture doesn't take it over", async () => {
    await still(frame(sign("live")));
    wall.set(frame(sign("export", "trident"), true));
    expect(seen(wall)).toEqual(["export"]);
    wall.set(frame(sign("next")));
    expect(seen(wall)).toEqual(["live"]);
    wall.dispose();
  });
  it("one that can't be made is tried once, and nothing waits for it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await still(frame(sign("broken", "trident")))).toBeLessThan(6);
    wall.set(frame(sign("broken", "trident")));
    await still(frame(sign("broken", "trident")));
    expect(made.began).toEqual(["broken quick"]);
    expect(making().any).toBe(false);
    warn.mockRestore();
    wall.dispose();
  });
  it("objects don't hold up the picture; the export has them at once", async () => {
    const things = ["heart", "star", "heart"].map((id) => `object:${id}`);
    wall.set(frame(null, false, things));
    expect(wall.root.children).toHaveLength(0);
    expect(making()).toEqual({ name: false, any: true });
    wall.set(frame(null, true, ["object:bolt"]));
    expect(seen(wall)).toHaveLength(1);
    await still(frame(null, false, things));
    expect(seen(wall)).toHaveLength(3);
    wall.dispose();
  });
});

describe("Work between the pictures", () => {
  it("the most important first; what is dropped never ends", async () => {
    const order: string[] = [];
    const m = new Maker(() => {});
    const work = function* (): Work<number> {
      for (let i = 0; i < 3; i++) yield;
      return 0;
    };
    m.add("later", 2, work(), () => order.push("later"));
    m.add("dropped", 1, work(), () => order.push("dropped"));
    m.add("first", 0, work(), () => order.push("first"));
    m.drop((k) => k === "dropped");
    await new Promise((r) => setTimeout(r, 120));
    expect(order).toEqual(["first", "later"]);
    expect(m.any).toBe(false);
  });

  it("what is asked for just now goes before all that is older", async () => {
    const order: string[] = [];
    const m = new Maker(() => {});
    const work = function* (): Work<number> {
      for (let i = 0; i < 3; i++) yield;
      return 0;
    };
    for (const key of ["a", "b", "c"]) {
      m.add(key, 0, work(), () => order.push(key));
      m.first(key);
    }
    m.first("b");
    m.first("nobody");
    await new Promise((r) => setTimeout(r, 120));
    expect(order).toEqual(["b", "c", "a"]);
  });
});
