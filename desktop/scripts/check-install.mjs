// This exercises the installed binary with its real identifier. It must
// never touch an existing profile, including on a self-hosted runner.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { constants, copyFileSync, existsSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { arch, homedir, release, version } from "node:os";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

const env = process.env;
assert(
  env.GITHUB_ACTIONS === "true" && env.AGILITY_RUNNER === "github-hosted" && env.RUNNER_TEMP,
  "Installed-app checks require a disposable GitHub-hosted runner",
);
assert(process.argv.length === 4, "Pass the installed executable and its installer");
const [executable, installer] = process.argv.slice(2).map((path) => resolve(path));
const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
assert.equal(config.identifier, "io.github.enesbrt.agility");
const data =
  process.platform === "win32"
    ? env.LOCALAPPDATA
    : process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support")
      : env.XDG_DATA_HOME || join(homedir(), ".local", "share");
assert(data, "Cannot resolve local app data");
const root = join(data, config.identifier);
assert(!existsSync(root), "Refusing to use an existing Agility profile");
const live = join(root, "workspace.sqlite3");
const marker = join(root, "initialized");
const fixture = join(env.RUNNER_TEMP, "legacy-9.sqlite3");
const schema = 15;
const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const original = digest(fixture);
const snapshots = () => readdirSync(root).filter((name) => name.startsWith("before-v"));
const checked = (path, expected, inspect) => {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF");
    assert.equal(db.prepare("PRAGMA application_id").get().application_id, 0x41474c59);
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, expected);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    return inspect(db);
  } finally {
    db.close();
  }
};

// Compare every legacy row, including the local draft and device settings.
// The fixture contains no real workspace data. Only fixed schema names
// from the checked-in migrations can become SQL identifiers.
const tables = checked(fixture, 9, (db) =>
  db
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(({ name }) => {
      assert(/^[a-z_]+$/.test(name));
      return name;
    }),
);
function contents(db) {
  return Object.fromEntries(
    tables.map((name) => [
      name,
      db
        .prepare('SELECT * FROM "' + name + '"')
        .all()
        .map((row) => JSON.stringify(row))
        .sort(),
    ]),
  );
}
const legacy = checked(fixture, 9, contents);
assert.equal(legacy.projects.length, 1);
assert.equal(legacy.tasks.length, 3);
assert.equal(legacy.note_drafts.length, 1);
assert.equal(legacy.workflow_columns.length, 6);

async function boot(label) {
  assert(!existsSync(marker), "Expected a new launch marker");
  const child = spawn(executable, [], { stdio: "inherit" });
  const stopped = once(child, "exit");
  const started = Date.now();
  // A startup failure may leave the window open with a recovery message.
  // Store creates the marker only after the webview has opened and validated
  // the live database. Never infer a successful launch from a PID alone.
  try {
    await once(child, "spawn");
    while (!existsSync(marker)) {
      assert(child.exitCode === null && child.signalCode === null, "App stopped during " + label);
      assert(Date.now() - started < 60_000, "No validated workspace during " + label);
      await delay(150);
    }
    await delay(600);
    assert(child.exitCode === null && child.signalCode === null, "App quit after " + label);
    console.log(label + " passed in " + (Date.now() - started) + " ms");
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 5000);
      try {
        await stopped;
      } finally {
        clearTimeout(force);
      }
    }
  }
}

console.log("Agility " + config.version + " · " + version() + " · " + release() + " · " + arch());
console.log("SHA-256 " + digest(installer) + "  " + basename(installer));
await boot("Clean install");
checked(live, schema, (db) => {
  assert.equal(db.prepare("SELECT count(*) AS n FROM projects").get().n, 0);
  assert.equal(db.prepare("SELECT revision FROM workspace_meta").get().revision, 0);
});
assert.deepEqual(snapshots(), []);
for (const suffix of ["-wal", "-shm", "-journal"]) assert(!existsSync(live + suffix));
renameSync(live, join(root, "clean.sqlite3"));
renameSync(marker, join(root, "clean.marker"));
copyFileSync(fixture, live, constants.COPYFILE_EXCL);
await boot("Upgrade from schema 9 to " + schema);
assert.deepEqual(checked(live, schema, contents), legacy);
const saved = snapshots();
assert.equal(saved.length, 1);
assert(saved[0].startsWith("before-v" + schema + "-"));
const preserved = join(root, saved[0]);
assert.deepEqual(checked(preserved, 9, contents), legacy);
const safety = digest(preserved);
const upgraded = digest(live);
renameSync(marker, join(root, "upgraded.marker"));
await boot("Reopen upgraded workspace");
assert.deepEqual(checked(live, schema, contents), legacy);
assert.deepEqual(snapshots(), saved);
assert.equal(digest(live), upgraded, "Relaunch rewrote the workspace");
assert.equal(digest(preserved), safety, "Relaunch rewrote the safety copy");
assert.equal(digest(fixture), original, "Input fixture was modified");
console.log(
  "All legacy tables, saved view, labels, blocked tasks, custom column, draft and private recovery copy verified.",
);
