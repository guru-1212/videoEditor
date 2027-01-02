import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { making, onMade } from "@/lib/client/steps-3d/making";
import { Crews } from "@/lib/client/steps-3d/toys/crews";

const net = vi.hoisted(() => ({ on: false, asked: [] as string[], here: new Set<string>() }));
vi.mock("@/lib/client/steps-3d/toys/figures", () => ({
  characterOf: (id: string) => (net.here.has(id) ? { id } : undefined),
  loadFigure: async (id: string) => {
    net.asked.push(id);
    if (!net.on) throw new Error("no connection");
    net.here.add(id);
  },
}));
// (Made at once, and without any shapes.)
vi.mock("@/lib/client/steps-3d/toys/toy", async () => {
  const { Group } = await import("three");
  return {
    middle: () => [0, 0],
    crewWork: function* () {
      return { root: new Group(), ready() {}, set() {}, dispose() {} };
    },
  };
});

const frame = (...figures: string[]) => ({ toys: { kinds: figures.map((figure) => ({ figure, wear: {} })), list: [], t: 0 }, zoom: 1, best: false, colors: [] });

describe("a figure that cannot be loaded", () => {
  let crews: Crews;
  let off: () => void;
  /** The picture that stands still: drawn again when something is new. */
  let shown: string[];
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(net, { on: false, asked: [], here: new Set() });
    crews = new Crews();
    shown = ["robot"];
    off = onMade(() => crews.set(frame(...shown)));
  });
  afterEach(() => {
    off();
    crews.dispose();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it("is asked for again a little later, and the user is told", async () => {
    crews.set(frame("robot"));
    expect(making()).toMatchObject({ name: true, toys: true });
    await wait(0);
    // Nobody waits for it now, but it is said.
    expect(making()).toEqual({ name: false, any: false, missing: true });
    for (let i = 0; i < 20; i++) crews.set(frame("robot"));
    await wait(1000);
    expect(net.asked).toEqual(["robot"]);
    await wait(2500);
    expect(net.asked).toEqual(["robot", "robot"]);
    expect(making().missing).toBe(true);
    // The connection is back.
    net.on = true;
    await wait(3500);
    expect(net.asked).toHaveLength(3);
    expect(making()).toEqual({ name: false, any: false });
    expect(crews.root.children).toHaveLength(1);
  });

  it("is left alone when another one is chosen, and asked for at once when the user comes back to it", async () => {
    crews.set(frame("robot"));
    await wait(0);
    shown = ["wooden"];
    net.on = true;
    crews.set(frame("wooden"));
    expect(making().missing).toBeUndefined();
    await wait(10_000);
    expect(net.asked).toEqual(["robot", "wooden"]);
    shown = ["robot"];
    crews.set(frame("robot"));
    await wait(100);
    expect(net.asked).toEqual(["robot", "wooden", "robot"]);
    expect(making()).toEqual({ name: false, any: false });
    expect(crews.root.children).toHaveLength(2);
  });

  it("does nothing any more when the picture is closed", async () => {
    crews.set(frame("robot"));
    crews.dispose();
    await wait(10_000);
    expect(net.asked).toEqual(["robot"]);
    expect(making()).toEqual({ name: false, any: false });
  });
});
