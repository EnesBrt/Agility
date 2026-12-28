// These tests require an isolated GUI session. A developer's "npm run smoke"
// never drives their desktop. The helpers can only address this launch's PID.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const windows = process.platform === "win32";
export const nativePickers =
  process.env.GITHUB_ACTIONS === "true" &&
  process.env.RUNNER_ENVIRONMENT === "github-hosted" &&
  (windows || process.platform === "linux");

export function checkPickers(pid) {
  assert(nativePickers && Number.isSafeInteger(pid) && pid > 0);
  const folder = mkdtempSync(join(tmpdir(), "agility-pickers-"));
  const backup = join(folder, "picker-roundtrip.agility");
  const helper = join(folder, "linux-dialogs");
  try {
    if (!windows) {
      execFileSync("cc", ["-Wall", "-Wextra", "-Werror", "tests/linux-dialogs.c", "-o", helper, "-lxdo"], {
        stdio: "inherit",
      });
    }
    const child = spawn(
      windows ? "powershell.exe" : helper,
      [
        ...(windows ? ["-NoProfile", "-NonInteractive", "-File", "tests/windows-dialogs.ps1"] : []),
        String(pid),
        backup,
      ],
      { stdio: "inherit", timeout: 95_000 },
    );
    let error;
    const done = new Promise((resolve) => {
      child.once("error", (problem) => {
        error = problem;
        resolve();
      });
      child.once("exit", (code) => {
        if (code !== 0) error = Error("Native picker helper exited with " + code);
        resolve();
      });
    });
    return {
      get error() {
        return error;
      },
      async finish() {
        await done;
        if (error) throw error;
        assert(statSync(backup).size > 0, "No backup file was created");
        console.log(
          "Verified native file dialogs: cancel, reopen, save, preview, match totals, cancel and restore keyboard focus.",
        );
      },
      dispose() {
        if (child.exitCode === null && !child.killed) child.kill();
        rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
      },
    };
  } catch (error) {
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    throw error;
  }
}
