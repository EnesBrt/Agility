// Launch the real webview with embedded resources, no Vite server and a unique app ID.
// Only a successful IPC call from the frontend opens the database.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

import { build } from "vite";
import { preparePickers, nativePickers } from "./test-pickers.mjs";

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

// Keep the test entry and extra permission out of the standard bundle.
const assets = resolve("src-tauri", "target", id);
const config = {
  identifier: id,
  productName: "Agility Smoke",
  build: { frontendDist: "target/" + id, beforeBuildCommand: null },
  app: {
    windows: [{ label: "main", title: "Agility Smoke", visible: nativePickers, width: 720, height: 500 }],
    security: {
      capabilities: [
        "main",
        { identifier: "smoke", windows: ["main"], permissions: ["core:app:allow-identifier"] },
      ],
    },
  },
};

function inspect() {
  const db = new DatabaseSync(join(root, "workspace.sqlite3"), { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=1500");
    const error = db.prepare("SELECT goal FROM projects WHERE name='Smoke failure'").get();
    assert(!error, "Native bridge failed: " + error?.goal);
    const { appearance } = db.prepare("SELECT appearance FROM device_settings").get();
    return appearance;
  } finally {
    db.close();
  }
}

async function launch(executable, checkpoint) {
  // The fourth launch can export a backup. Compile its helper first so that
  // the dialog and focus deadlines only measure the actual interactions.
  const dialogs = checkpoint === "system" && nativePickers ? await preparePickers() : undefined;
  const app = spawn(executable, [], {
    stdio: "inherit",
    // Restrict only the app's environment. Keep the host and build tools unchanged.
    env: {
      ...process.env,
      PATH: windows ? join(process.env.SystemRoot, "System32") : assets,
      HTTP_PROXY: "http://127.0.0.1:1",
      HTTPS_PROXY: "http://127.0.0.1:1",
    },
  });
  const stopped = once(app, "exit");
  try {
    let pickerStarted = false;
    const started = Date.now();
    while (true) {
      assert.equal(app.exitCode, null, "The app exited before completing its checks");
      assert.equal(app.signalCode, null, "The app terminated unexpectedly");
      assert(
        Date.now() - started < (dialogs ? 100_000 : 60_000),
        "Timed out at native checkpoint " + checkpoint,
      );
      if (dialogs?.error) throw dialogs.error;
      if (existsSync(join(root, "initialized"))) {
        const state = inspect();
        // The fourth launch starts in light mode and signals dark only
        // after Home mounts. Avoid inspecting transient GTK startup windows.
        if (dialogs && !pickerStarted && state === "dark") {
          dialogs.start(app.pid);
          pickerStarted = true;
        }
        if (state === checkpoint) break;
      }
      await delay(200);
    }
    if (dialogs) {
      assert(pickerStarted, "The test workspace never signaled picker readiness");
      await dialogs.finish();
    }
  } finally {
    dialogs?.dispose();
    if (app.exitCode === null && app.signalCode === null) {
      app.kill(checkpoint === "dark" ? "SIGKILL" : "SIGTERM");
      const force = setTimeout(() => app.kill("SIGKILL"), 5000);
      try {
        await stopped;
      } finally {
        clearTimeout(force);
      }
    }
  }
}

try {
  await build({
    define: { SMOKE_ID: JSON.stringify(id), SMOKE_PICKERS: JSON.stringify(nativePickers) },
    build: { outDir: assets },
    plugins: [
      {
        name: "agility-native-smoke",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            html.replace("</body>", '<script type="module" src="/tests/bridge-smoke.ts"></script></body>'),
        },
      },
    ],
  });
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
      [
        "metadata",
        "--format-version",
        "1",
        "--locked",
        "--no-deps",
        "--manifest-path",
        "src-tauri/Cargo.toml",
      ],
      { encoding: "utf8" },
    ),
  );
  const executable = join(metadata.target_directory, "debug", windows ? "agility.exe" : "agility");
  assert(existsSync(executable), "Missing the native executable");

  // The webview writes these preferences only after each checkpoint succeeds.
  for (const checkpoint of ["light", "dark", "light"]) await launch(executable, checkpoint);
  // Model a moved checkout only in the disposable profile while the app is closed.
  const seed = new DatabaseSync(join(root, "workspace.sqlite3"));
  try {
    seed
      .prepare("INSERT INTO local_repositories SELECT id,? FROM projects")
      .run(join(root, "Moved checkout"));
    seed.exec("INSERT INTO git_links SELECT id,'branch','topic/AG-2' FROM tasks WHERE number=2");
  } finally {
    seed.close();
  }
  await launch(executable, "system");
  const db = new DatabaseSync(join(root, "workspace.sqlite3"), { readOnly: true });
  try {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 15);
    assert.deepEqual(
      db
        .prepare(
          "SELECT s.number, r.outcome, r.result, r.improvement FROM sprint_reviews r JOIN sprints s ON r.sprint_id = s.id",
        )
        .all()
        .map((row) => [row.number, row.outcome, row.result, row.improvement]),
      [[1, "partial", "Reopened offline", "Try a second device"]],
    );
    assert.equal(
      db.prepare("SELECT number FROM sprints WHERE session_target IS NULL AND review_date IS NULL").get()
        .number,
      2,
    );
    assert.deepEqual(
      db
        .prepare("SELECT s.number, w.note FROM work_sessions w JOIN sprints s ON w.sprint_id = s.id")
        .all()
        .map((row) => [row.number, row.note]),
      [[1, "Checked keyboard order"]],
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM acceptance_criteria WHERE met=1").get().n, 1);
    assert.equal(
      db.prepare("SELECT estimate_minutes FROM task_plans WHERE level='subtask'").get().estimate_minutes,
      45,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM workflow_columns").get().n, 6);
    assert.equal(db.prepare("SELECT count(*) AS n FROM task_columns").get().n, 1);
    assert.equal(
      db
        .prepare(
          "SELECT t.number FROM tasks t JOIN task_columns p ON t.id=p.task_id JOIN workflow_columns c ON c.project_id=p.project_id AND c.id=p.column_id WHERE c.name='Triage' AND c.wip_limit=1 AND c.position=4 AND c.stage=t.stage",
        )
        .get().number,
      2,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM dependencies").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM blockers").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM saved_views").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM task_labels").get().n, 3);
    assert.equal(db.prepare("SELECT count(*) AS n FROM projects").get().n, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM tasks").get().n, 3);
    assert.equal(db.prepare("SELECT stage FROM tasks WHERE number=1").get().stage, "done");
    assert.deepEqual(
      db
        .prepare(
          "SELECT number, goal, started_at_ms IS NOT NULL AS started, ended_at_ms IS NOT NULL AS ended FROM sprints ORDER BY number",
        )
        .all()
        .map((row) => [row.number, row.goal, row.started, row.ended]),
      [
        [1, "Check offline recovery", 1, 1],
        [2, "Continue exporting", 1, 0],
      ],
    );
    assert.deepEqual(
      db
        .prepare(
          "SELECT s.number AS sprint, t.number AS task, i.optional, i.stage_at_end FROM sprint_items i JOIN sprints s ON s.id=i.sprint_id JOIN tasks t ON t.id=i.task_id ORDER BY s.number, t.number",
        )
        .all()
        .map((row) => [row.sprint, row.task, row.optional, row.stage_at_end]),
      [
        [1, 1, 0, "done"],
        [1, 2, 1, "backlog"],
        [2, 2, 1, null],
        [2, 3, 0, null],
      ],
    );
    assert.deepEqual(
      db
        .prepare("SELECT status FROM task_checks ORDER BY position")
        .all()
        .map((row) => row.status),
      ["passed", "skipped"],
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM note_drafts").get().n, 0);
    assert.equal(
      db.prepare("SELECT next_action FROM resume_notes").get().next_action,
      "Check keyboard order",
    );
    assert.equal(
      db
        .prepare(
          "SELECT count(*) AS n FROM retrospectives WHERE completed_at_ms IS NOT NULL AND outcome='mixed' AND previous='Try a second device'",
        )
        .get().n,
      1,
    );
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
  // Add a long column to the already verified, disposable project. The
  // release and earlier task history stay in place for the fifth launch.
  const large = new DatabaseSync(join(root, "workspace.sqlite3"));
  try {
    large.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    const { id, next_task_no: first } = large
      .prepare("SELECT id,next_task_no FROM projects WHERE name='Agility'")
      .get();
    const { count } = large
      .prepare(
        "SELECT count(*) AS count FROM tasks WHERE project_id=? AND stage='backlog' AND archived_at_ms IS NULL",
      )
      .get(id);
    const insert = large.prepare(
      "INSERT INTO tasks(id,project_id,number,title,position,created_at_ms) VALUES (?,?,?,?,?,?)",
    );
    for (let i = 0; i < 5000; i++)
      insert.run(randomUUID(), id, first + i, "Import record " + (i + 1), count + i, Date.now());
    large.prepare("UPDATE projects SET next_task_no=? WHERE id=?").run(first + 5000, id);
    large.exec("UPDATE workspace_meta SET revision=revision+5000; COMMIT");
  } finally {
    large.close();
  }
  const started = Date.now();
  await launch(executable, "light");
  console.log(
    "Large board, backlog and search passed in " +
      (Date.now() - started) +
      " ms including startup and shutdown.",
  );
  console.log(
    "Agility passed five native launches, one-click resume, draft within two seconds, interrupted editing, retry, checklist review, sprint planning, session logging and correction, review drafts, outcomes, carry-over, a goal-only sprint, labels, a saved search, linked acceptance criteria, dependencies, a canceled blocked move, custom columns, horizontal scrolling, a canceled WIP overrun, multi-sprint planning, release review, journal search, a moved repository, insights, a resumed retrospective and a task suggestion.",
  );
} finally {
  for (const folder of [assets, root])
    rmSync(folder, { recursive: true, force: true, maxRetries: windows ? 12 : 5 });
}
