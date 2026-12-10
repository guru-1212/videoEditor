/**
 * Background worker. Runs outside the web server so long renders never hit request
 * time limits. Two lanes run in parallel:
 *   - light: probe (thumbnails/proxies) and analyze (beat detection)
 *   - render: video exports (one at a time)
 *
 * Jobs are JSON files in data/jobs. Interrupted jobs are retried once on restart;
 * temporary files are cleaned up periodically.
 */
import "./env";
import fs from "node:fs/promises";
import path from "node:path";
import { cancelFile, createJob, dirs, ensureDirs, listAssets, listJobs, saveJob, writeHeartbeat } from "../src/lib/server/store";
import { FFMPEG } from "../src/lib/server/ffmpeg";
import type { Job, JobType } from "../src/lib/engine/types";
import { CancelError, createContext } from "./context";
import { analyzer, pythonPath, runAnalyze } from "./jobs/analyze";
import { runProbe } from "./jobs/probe";
import { runRender } from "./jobs/render";

const HANDLERS: Record<JobType, (ctx: ReturnType<typeof createContext>["ctx"]) => Promise<void>> = {
  probe: runProbe,
  analyze: runAnalyze,
  render: runRender,
};

const LANES: { name: string; types: JobType[]; busy: string | null }[] = [
  { name: "light", types: ["probe", "analyze"], busy: null },
  { name: "render", types: ["render"], busy: null },
];

const MAX_ATTEMPTS = 2;
let stopping = false;

async function recoverInterrupted() {
  const running = await listJobs({ status: ["running"] });
  for (const job of running) {
    const retry = job.attempts < MAX_ATTEMPTS && job.type !== "render";
    await saveJob({
      ...job,
      status: retry ? "queued" : "error",
      message: retry ? "Retrying after restart" : "Interrupted",
      error: retry
        ? undefined
        : job.type === "render"
          ? "The export stopped because the worker restarted (often: the computer ran out of memory). Try again, or export at 720p."
          : "The worker stopped while this job was running. Please try again.",
      finishedAt: retry ? undefined : new Date().toISOString(),
    });
    console.log(`[worker] ${retry ? "re-queued" : "failed"} interrupted ${job.type} job ${job.id}`);
  }
}

async function runJob(job: Job) {
  job.status = "running";
  job.attempts += 1;
  job.startedAt = new Date().toISOString();
  job.message = "Starting";
  job.progress = 0;
  await saveJob(job);
  const { ctx, flush, dispose, getResult } = createContext(job);
  const started = Date.now();
  try {
    await HANDLERS[job.type](ctx);
    await flush();
    job.status = "done";
    job.progress = 1;
    job.result = getResult();
    job.eta = 0;
    console.log(`[worker] ${job.type} ${job.id} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } catch (e) {
    await flush();
    if (e instanceof CancelError || ctx.signal.aborted) {
      job.status = "canceled";
      job.message = "Canceled";
    } else {
      const msg = (e as Error).message || String(e);
      // Probe/analyze are safe to retry once; renders report the failure.
      const transient = /EBUSY|EPERM|ECONNRESET|spawn/i.test(msg) && job.attempts < MAX_ATTEMPTS && job.type !== "render";
      job.status = transient ? "queued" : "error";
      job.error = msg.slice(0, 1000);
      job.message = transient ? "Retrying" : "Failed";
      console.error(`[worker] ${job.type} ${job.id} failed:`, msg);
    }
  } finally {
    dispose();
    if (job.status !== "queued") job.finishedAt = new Date().toISOString();
    await saveJob(job);
    await fs.rm(cancelFile(job.id), { force: true });
  }
}

async function tick() {
  const queued = await listJobs({ status: ["queued"] });
  for (const lane of LANES) {
    if (lane.busy) continue;
    const job = queued.find((j) => lane.types.includes(j.type));
    if (!job) continue;
    lane.busy = job.id;
    runJob(job)
      .catch((e) => console.error("[worker] unexpected", e))
      .finally(() => (lane.busy = null));
  }
}

async function cleanup() {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const entry of await fs.readdir(dirs.tmp).catch(() => [] as string[])) {
    if (entry === "numba") continue;
    const p = path.join(dirs.tmp, entry);
    const st = await fs.stat(p).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fs.rm(p, { recursive: true, force: true });
  }
  // Keep finished job records for a week.
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  for (const j of await listJobs({ status: ["done", "error", "canceled"] })) {
    if (j.type !== "render" && (j.finishedAt ?? j.createdAt) < weekAgo) await fs.rm(path.join(dirs.jobs, `${j.id}.json`), { force: true });
  }
}

/** Queue best-moment detection for videos uploaded before it existed (once per video). */
async function backfillHighlights() {
  const pending = new Set((await listJobs({ type: "probe", status: ["queued", "running"] })).map((j) => j.assetId));
  for (const a of await listAssets()) {
    if (a.kind !== "video" || a.status !== "ready" || a.highlights || pending.has(a.id)) continue;
    await createJob("probe", { assetId: a.id, payload: { assetId: a.id, highlightsOnly: true }, message: "Waiting to find the best moments" });
  }
}

async function main() {
  await ensureDirs();
  console.log(`[worker] started (pid ${process.pid})`);
  console.log(`[worker] ffmpeg: ${FFMPEG}`);
  console.log(`[worker] python: ${pythonPath()}`);
  await recoverInterrupted();
  await cleanup().catch(() => undefined);
  await backfillHighlights().catch((e) => console.error("[worker] highlight backfill failed", e));
  analyzer.warm(); // import librosa now so the first analysis starts instantly

  const beat = async () => {
    await writeHeartbeat({ pid: process.pid, lanes: LANES.map((l) => ({ name: l.name, busy: l.busy })), ffmpeg: FFMPEG, python: pythonPath() }).catch(() => undefined);
  };
  await beat();
  setInterval(beat, 2000);
  setInterval(() => void cleanup().catch(() => undefined), 3600 * 1000);

  while (!stopping) {
    await tick().catch((e) => console.error("[worker] tick failed", e));
    await new Promise((r) => setTimeout(r, 500));
  }
}

// A stray failed promise (e.g. a progress write) must not take the whole worker down mid-export.
process.on("unhandledRejection", (e) => console.error("[worker] unhandled rejection (ignored):", e));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    stopping = true;
    console.log("[worker] stopping");
    analyzer.dispose();
    setTimeout(() => process.exit(0), 300);
  });
}

void main();
