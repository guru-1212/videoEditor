#!/usr/bin/env node
/** Run the Python analyzer tests inside its virtual environment: npm run test:py */
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const envPy = process.env.PYTHON_PATH && existsSync(process.env.PYTHON_PATH) && statSync(process.env.PYTHON_PATH).isFile() ? process.env.PYTHON_PATH : "";
const py = envPy || path.join(root, "analyzer", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
if (!existsSync(py)) {
  console.error("Python environment missing — run `npm run setup` first.");
  process.exit(1);
}
const r = spawnSync(py, ["-m", "pytest", "-q", ...process.argv.slice(2)], { cwd: path.join(root, "analyzer"), stdio: "inherit" });
process.exit(r.status ?? 1);
