import { describe, expect, it } from "vitest";
import { NO_STEP, type CamStep } from "@/lib/engine/camera-motion";
import { AUTO_SHAKE, buildStab, correctionAt, shakeLabel, steadyOn } from "@/lib/engine/stabilize";

const HZ = 30;
/** Steps of a camera path: pan[t] is where the picture sits (fraction of the frame). */
function stepsOf(seconds: number, pathX: (t: number) => number, pathY: (t: number) => number = () => 0): { t: number; step: CamStep }[] {
  const out: { t: number; step: CamStep }[] = [];
  let px = pathX(0);
  let py = pathY(0);
  for (let i = 0; i <= seconds * HZ; i++) {
    const t = i / HZ;
    const x = pathX(t);
    const y = pathY(t);
    out.push({ t, step: i ? { s: 1, r: 0, x: x - px, y: y - py, c: 0.9 } : NO_STEP });
    px = x;
    py = y;
  }
  return out;
}
const rms = (v: number[]) => Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length);

describe("stabilize", () => {
  const jitter = (t: number) => 0.012 * Math.sin(2 * Math.PI * 7 * t) + 0.006 * Math.sin(2 * Math.PI * 11 * t + 1);

  it("measures shake: a tripod is steady, handheld jitter is shaky, a slow pan is not shake", () => {
    expect(buildStab(stepsOf(6, () => 0)).shake).toBeLessThan(AUTO_SHAKE);
    expect(buildStab(stepsOf(6, (t) => 0.05 * t)).shake).toBeLessThan(AUTO_SHAKE);
    const shaky = buildStab(stepsOf(6, jitter));
    expect(shaky.shake).toBeGreaterThan(AUTO_SHAKE * 2);
    expect(shakeLabel(shaky.shake)).not.toBe("Steady");
  });

  it("removes the jitter and keeps the pan", () => {
    const pan = (t: number) => 0.05 * t;
    const path = (t: number) => pan(t) + jitter(t);
    const d = buildStab(stepsOf(6, path));
    const before: number[] = [];
    const after: number[] = [];
    for (let i = 2 * HZ; i <= 4 * HZ; i++) {
      const t = i / HZ;
      before.push(path(t) - pan(t));
      after.push(path(t) + correctionAt(d, t).x - pan(t));
    }
    expect(rms(after)).toBeLessThan(rms(before) * 0.2);
  });

  it("crops just enough: more for more shake, never a lot", () => {
    const calm = buildStab(stepsOf(6, (t) => 0.002 * Math.sin(2 * Math.PI * 7 * t)));
    const shaky = buildStab(stepsOf(6, jitter));
    const crop = (d: ReturnType<typeof buildStab>) => Math.max(...d.t.map((t) => correctionAt(d, t).s));
    expect(crop(calm)).toBeLessThan(crop(shaky));
    expect(crop(shaky)).toBeGreaterThan(1.02);
    expect(crop(shaky)).toBeLessThan(1.12);
  });

  it("doesn't jump at the ends of the video", () => {
    const d = buildStab(stepsOf(6, (t) => 0.1 * t));
    const a = correctionAt(d, 0);
    const b = correctionAt(d, 3);
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.01);
  });

  it("ignores steps that couldn't be measured", () => {
    const steps = stepsOf(4, jitter).map((s, i) => (i % 5 === 0 ? { ...s, step: { ...s.step, c: 0.05 } } : s));
    const d = buildStab(steps);
    expect(d.t.length).toBe(steps.length);
    expect(Number.isFinite(d.shake)).toBe(true);
  });

  it("Auto steadies shaky videos only; On always; Off never; nothing without a measure", () => {
    const shaky = buildStab(stepsOf(6, jitter));
    const still = buildStab(stepsOf(6, () => 0));
    expect(steadyOn("auto", shaky)).toBe(true);
    expect(steadyOn(undefined, shaky)).toBe(true);
    expect(steadyOn("auto", still)).toBe(false);
    expect(steadyOn("on", still)).toBe(true);
    expect(steadyOn("off", shaky)).toBe(false);
    expect(steadyOn("on", undefined)).toBe(false);
  });
});
