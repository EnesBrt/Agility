// Launch the real webview with embedded resources, no Vite server and a unique app ID.
// Only a successful IPC call from the frontend opens the database.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

const windows = process.platform === "win32";
const id = "io.github.enesbrt.agility.smoke" + randomUUID().replaceAll("-", "");
const appData = windows
  ? process.env.LOCALAPPDATA
  : process.platform === "darwin"
    ? join(homedir(), "Library", "Application Support")
    : process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
assert(appData, "Could not determine the local application directory");
const root = join(appData, id);
assert(!existsSync(root), "Refusing to use an existing workspace");

const config = {
  identifier: id,
  productName: "Agility Smoke",
  app: { windows: [{ label: "main", title: "Agility Smoke", visible: false }] },
};
execFileSync(
  process.execPath,
  [
    "node_modules/@tauri-apps/cli/tauri.js",
    "build",
    "--debug",
    "--no-bundle",
    "--ci",
    "--config",
    JSON.stringify(config),
    "--",
    "--locked",
  ],
  { stdio: "inherit" },
);
const metadata = JSON.parse(
  execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--locked", "--no-deps", "--manifest-path", "src-tauri/Cargo.toml"],
    { encoding: "utf8" },
  ),
);
const executable = join(metadata.target_directory, "debug", windows ? "agility.exe" : "agility");
assert(existsSync(executable), "Missing the native executable");
const app = spawn(executable, [], {
  stdio: "inherit",
  env: { ...process.env, HTTP_PROXY: "http://127.0.0.1:1", HTTPS_PROXY: "http://127.0.0.1:1" },
});
const stopped = once(app, "exit");
try {
  const started = Date.now();
  while (!existsSync(join(root, "initialized"))) {
    assert.equal(app.exitCode, null, "The app exited before opening its workspace");
    assert.equal(app.signalCode, null, "The app terminated unexpectedly");
    assert(Date.now() - started < 60_000, "Timed out waiting for the webview to load Home");
    await delay(200);
  }
  const db = new DatabaseSync(join(root, "workspace.sqlite3"), { readOnly: true });
  try {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM projects").get().n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM tasks").get().n, 0);
    assert.equal(db.prepare("SELECT appearance FROM device_settings").get().appearance, "system");
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
  console.log("Agility launched with an empty local workspace through the native command bridge.");
} finally {
  if (app.exitCode === null && app.signalCode === null) {
    app.kill();
    const force = setTimeout(() => app.kill("SIGKILL"), 5000);
    try {
      await stopped;
    } finally {
      clearTimeout(force);
    }
  }
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
