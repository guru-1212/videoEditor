/**
 * Render-chunk process: renders a frame range of an export to a video-only segment.
 * Usage: tsx worker/render-chunk.ts <spec.json> <n0> <n1> <out.mp4>
 * Prints "F <framesDone>" lines for progress.
 */
import fs from "node:fs";
import { renderFrames, type FrameRangeSpec } from "./jobs/render";

async function main() {
  const [specFile, n0, n1, out] = process.argv.slice(2);
  const spec = JSON.parse(fs.readFileSync(specFile, "utf8")) as FrameRangeSpec;
  await renderFrames(spec, Number(n0), Number(n1), out, (n) => process.stdout.write(`F ${n}\n`));
}

main().then(
  () => process.exit(0),
  (e) => {
    process.stderr.write(`${(e as Error).message}\n`);
    process.exit(1);
  },
);
