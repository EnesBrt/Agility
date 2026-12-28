// These tests require an isolated GUI session. A developer's "npm run smoke"
// never drives their desktop. The helpers can only address this launch's PID.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const windows = process.platform === "win32";
export const nativePickers =
  process.env.GITHUB_ACTIONS === "true" &&
  process.env.RUNNER_ENVIRONMENT === "github-hosted" &&
  (windows || process.platform === "linux");

export async function preparePickers() {
  assert(nativePickers);
  const folder = mkdtempSync(join(tmpdir(), "agility-pickers-"));
  const backup = join(folder, "picker-roundtrip.agility");
  const helper = join(folder, "linux-dialogs");
  let child, done, error;
  function monitor(process) {
    child = process;
    done = new Promise((resolve) => {
      child.once("error", (problem) => {
        error = problem;
        resolve();
      });
      child.once("exit", (code) => {
        if (code !== 0) error = Error("Native picker helper exited with " + code);
        resolve();
      });
    });
  }
  function dispose() {
    if (child && child.exitCode === null && !child.killed) child.kill();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
  try {
    if (windows) {
      // Cold PowerShell startup and C# compilation can outlast an entire
      // picker check. Wait for a ready signal before the webview starts.
      const ready = Promise.withResolvers();
      monitor(
        spawn(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-File", "tests/windows-dialogs.ps1", backup],
          { stdio: ["pipe", "pipe", "inherit"], timeout: 150_000 },
        ),
      );
      child.stdin.on("error", (problem) => {
        error = problem;
      });
      const output = createInterface({ input: child.stdout, crlfDelay: Infinity });
      output.on("line", (line) => {
        console.log(line);
        if (line === "Agility picker ready") ready.resolve();
      });
      await Promise.race([
        ready.promise,
        done.then(() => {
          throw error ?? Error("Windows picker helper stopped during startup");
        }),
      ]);
    } else {
      execFileSync("cc", ["-Wall", "-Wextra", "-Werror", "tests/linux-dialogs.c", "-o", helper, "-lxdo"], {
        stdio: "inherit",
      });
    }
    return {
      start(pid) {
        assert(Number.isSafeInteger(pid) && pid > 0);
        if (windows) child.stdin.end(String(pid) + "\n");
        else monitor(spawn(helper, [String(pid), backup], { stdio: "inherit", timeout: 95_000 }));
      },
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
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
