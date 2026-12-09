import { afterEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { pythonPath } from "../../worker/jobs/analyze";

const saved = process.env.PYTHON_PATH;
afterEach(() => {
  if (saved === undefined) delete process.env.PYTHON_PATH;
  else process.env.PYTHON_PATH = saved;
});

describe("pythonPath", () => {
  it("ignores PYTHON_PATH when it is a folder (the Codespaces Python feature sets one)", () => {
    process.env.PYTHON_PATH = os.tmpdir();
    expect(pythonPath()).not.toBe(os.tmpdir());
  });

  it("ignores PYTHON_PATH when the file does not exist", () => {
    process.env.PYTHON_PATH = path.join(os.tmpdir(), "no-such-python");
    expect(pythonPath()).not.toContain("no-such-python");
  });

  it("uses PYTHON_PATH when it names a real file", () => {
    process.env.PYTHON_PATH = process.execPath; // any existing executable file
    expect(pythonPath()).toBe(process.execPath);
  });
});
