// SPDX-License-Identifier: AGPL-3.0-only
import { execFile, type ExecFileOptions } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// A server without a console can still open a new one for each hardware probe on Windows.
export function execFileAsync(file: string, args: readonly string[], options: ExecFileOptions = {}) {
  return run(file, args, { ...options, encoding: "utf8", windowsHide: true, shell: false });
}
