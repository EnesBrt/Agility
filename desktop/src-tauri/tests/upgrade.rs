use agility::{
    domain::{Appearance, Error, Stage},
    storage::Store,
};
use rusqlite::Connection;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tempfile::tempdir;

const LIVE: &str = "workspace.sqlite3";
const ACTIVE: &str = "d15a44ea-e9ec-47dc-9008-e04cd9f22d0d";

fn legacy(path: &Path, portable: bool) {
    let db = Connection::open(path).unwrap();
    db.execute_batch(include_str!("../migrations/001_workspace.sql"))
        .unwrap();
    db.execute_batch(
        "PRAGMA user_version = 1;
         INSERT INTO workspace_meta (singleton, workspace_id, revision)
            VALUES (1, '2f775532-e892-4d44-b27e-8ecebc3fff90', 6);
         INSERT INTO projects (id, code, name, next_task_no, last_open_rev, created_at_ms)
            VALUES ('bfecfd69-c47d-4733-a72f-fd28d970cb1e', 'AG', 'Agilité', 4, 1, 10);
         INSERT INTO tasks (id, project_id, number, title, stage, position, last_focus_rev, last_focus_at_ms, created_at_ms)
            VALUES ('d15a44ea-e9ec-47dc-9008-e04cd9f22d0d', 'bfecfd69-c47d-4733-a72f-fd28d970cb1e', 1, 'Active', 'testing', 0, 5, 12, 11),
                   ('5de293ae-f337-41c4-a556-2eb3af3e5668', 'bfecfd69-c47d-4733-a72f-fd28d970cb1e', 2, 'Closed', 'done', 0, NULL, NULL, 11),
                   ('7cff3b91-0855-49c6-b200-a7881d268490', 'bfecfd69-c47d-4733-a72f-fd28d970cb1e', 3, 'New', 'backlog', 0, NULL, NULL, 11);
         INSERT INTO resume_notes VALUES ('d15a44ea-e9ec-47dc-9008-e04cd9f22d0d', '', 'Verified', '', 13);"
    ).unwrap();
    if portable {
        db.execute("UPDATE workspace_meta SET snapshot_at_ms = 15", [])
            .unwrap();
    } else {
        db.execute("INSERT INTO device_settings VALUES (1, 'dark')", [])
            .unwrap();
        db.execute(
            "INSERT INTO note_drafts VALUES (?1, '', 'Unconfirmed', '', 14)",
            [ACTIVE],
        )
        .unwrap();
    }
}

fn copies(root: &Path) -> Vec<PathBuf> {
    fs::read_dir(root)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|file| {
            file.file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("before-v15-")
        })
        .collect()
}

fn version(db: &Connection) -> i64 {
    db.query_row("PRAGMA user_version", [], |r| r.get(0))
        .unwrap()
}

#[test]
fn version_two_upgrades_keep_checklists_and_create_no_sprints() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    fs::create_dir(&root).unwrap();
    let live = root.join(LIVE);
    let portable = tmp.path().join("prior.agility");
    for (path, backup) in [(&live, false), (&portable, true)] {
        legacy(path, backup);
        let db = Connection::open(path).unwrap();
        db.execute_batch(include_str!("../migrations/002_checklists.sql"))
            .unwrap();
        db.execute_batch(
            "PRAGMA user_version = 2;
            INSERT INTO project_checks SELECT id, 0, 'Review the diff' FROM projects;
            INSERT INTO task_checks VALUES
                ('c77d84b2-4334-4e72-b82b-1456bbfa71d1','d15a44ea-e9ec-47dc-9008-e04cd9f22d0d',1,0,'Review the diff','passed'),
                ('8acae40e-6607-44a7-96c3-016b1e389c07','d15a44ea-e9ec-47dc-9008-e04cd9f22d0d',0,0,'Check on another device','skipped');",
        ).unwrap();
    }
    let store = Store::open(&root).unwrap();
    let home = store.home().unwrap();
    assert!(home.projects[0].sprints.is_empty());
    assert_eq!(home.projects[0].definition, ["Review the diff"]);
    assert_eq!(home.projects[0].tasks[1].checks.len(), 2);
    assert!(home.projects[0].tasks[1].draft.is_some());
    let saved = copies(&root);
    assert_eq!(saved.len(), 1);
    assert_eq!(version(&Connection::open(&saved[0]).unwrap()), 2);
    let bytes = fs::read(&portable).unwrap();
    let mut target = Store::open(&tmp.path().join("destination")).unwrap();
    let preview = target.preview_restore(&portable).unwrap();
    assert_eq!((preview.sprints, preview.ended_sprints), (0, 0));
    let token = preview.token;
    let imported = target.apply_restore(token).unwrap();
    assert_eq!(
        imported.projects[0].tasks[1].checks,
        home.projects[0].tasks[1].checks
    );
    assert!(imported.projects[0].sprints.is_empty());
    assert_eq!(fs::read(portable).unwrap(), bytes);
}

#[test]
fn live_upgrade_keeps_private_data_and_the_first_unmodified_snapshot() {
    let dir = tempdir().unwrap();
    let workspace = dir.path().join("live");
    fs::create_dir(&workspace).unwrap();
    let root = workspace.as_path();
    let live = root.join(LIVE);
    legacy(&live, false);
    let store = Store::open(root).unwrap();
    let home = store.home().unwrap();
    assert_eq!(home.appearance, Appearance::Dark);
    assert_eq!(home.version.revision, "6");
    assert_eq!(home.resume_id.as_deref(), Some(ACTIVE));
    assert!(home.projects[0].definition.is_empty());
    let tasks = &home.projects[0].tasks;
    assert!(tasks.iter().all(|task| task.checks.is_empty()));
    assert!(!tasks[0].checks_started);
    assert!(tasks[1].checks_started && tasks[2].checks_started);
    assert_eq!(tasks[2].stage, Stage::Done);
    assert_eq!(
        tasks[1].draft.as_ref().unwrap().fields.next_action,
        "Unconfirmed"
    );
    assert_eq!(
        tasks[1].note.as_ref().unwrap().fields.next_action,
        "Verified"
    );
    assert!(!home.has_recovery && store.list_recovery().unwrap().is_empty());
    assert_eq!(
        store
            .create_backup(&dir.path().join("draft.agility"))
            .unwrap_err(),
        Error::PendingDraft
    );
    drop(store);
    assert_eq!(version(&Connection::open(&live).unwrap()), 15);
    let saved = copies(root);
    assert_eq!(saved.len(), 1);
    let original = Connection::open(&saved[0]).unwrap();
    assert_eq!(version(&original), 1);
    assert_eq!(
        original
            .query_row("SELECT next_action FROM note_drafts", [], |r| r
                .get::<_, String>(0))
            .unwrap(),
        "Unconfirmed"
    );
    assert_eq!(
        original
            .query_row("SELECT appearance FROM device_settings", [], |r| r
                .get::<_, String>(0))
            .unwrap(),
        "dark"
    );
    let reopened = Store::open(root).unwrap();
    assert_eq!(reopened.home().unwrap().projects, home.projects);
    assert_eq!(copies(root), saved);
}

#[test]
fn restoring_an_old_backup_only_upgrades_the_verified_staging_file() {
    let dir = tempdir().unwrap();
    let incoming = dir.path().join("original.agility");
    legacy(&incoming, true);
    let original = fs::read(&incoming).unwrap();
    let root = dir.path().join("live");
    let mut store = Store::open(&root).unwrap();
    store.set_appearance(Appearance::Light).unwrap();
    let preview = store.preview_restore(&incoming).unwrap();
    assert_eq!(preview.captured_at, 15);
    assert_eq!(preview.tasks, 3);
    assert_eq!((preview.sprints, preview.ended_sprints), (0, 0));
    assert!(store.home().unwrap().projects.is_empty());
    store.cancel_restore(preview.token);
    assert_eq!(fs::read(&incoming).unwrap(), original);
    let token = store.preview_restore(&incoming).unwrap().token;
    let restored = store.apply_restore(token).unwrap();
    assert_eq!(restored.appearance, Appearance::Light);
    assert_eq!(restored.projects[0].name, "Agilité");
    assert_eq!(restored.resume_id.as_deref(), Some(ACTIVE));
    assert!(restored.projects[0].tasks[1].checks_started);
    assert_eq!(
        restored.projects[0].tasks[1]
            .note
            .as_ref()
            .unwrap()
            .fields
            .next_action,
        "Verified"
    );
    assert_eq!(fs::read(&incoming).unwrap(), original);
    assert!(copies(&root).is_empty());
    let history = store.list_recovery().unwrap();
    let token = store.preview_recovery(history[0].id).unwrap().token;
    assert!(store.apply_restore(token).unwrap().projects.is_empty());
}

#[test]
fn malformed_legacy_files_are_never_migrated() {
    let dir = tempdir().unwrap();
    let live = dir.path().join(LIVE);
    legacy(&live, false);
    Connection::open(&live)
        .unwrap()
        .execute("UPDATE tasks SET position = 99 WHERE stage = 'testing'", [])
        .unwrap();
    let before = fs::read(&live).unwrap();
    assert!(matches!(
        Store::open(dir.path()),
        Err(Error::InvalidWorkspace)
    ));
    assert_eq!(fs::read(&live).unwrap(), before);
    assert!(copies(dir.path()).is_empty());
    let incoming = dir.path().join("broken.agility");
    legacy(&incoming, true);
    Connection::open(&incoming)
        .unwrap()
        .execute("DROP TABLE resume_notes", [])
        .unwrap();
    let mut store = Store::open(&dir.path().join("clean")).unwrap();
    assert_eq!(
        store.preview_restore(&incoming).unwrap_err(),
        Error::InvalidBackup
    );
    assert!(store.home().unwrap().projects.is_empty());
}

fn legacy_sprints(path: &Path, portable: bool) {
    legacy(path, portable);
    let db = Connection::open(path).unwrap();
    db.execute_batch(include_str!("../migrations/002_checklists.sql"))
        .unwrap();
    db.execute_batch(include_str!("../migrations/003_sprints.sql"))
        .unwrap();
    db.execute_batch(
        "PRAGMA user_version = 3;
         INSERT INTO sprints VALUES
            ('4e09c509-ed72-4c67-befc-bf68ad542e3b','bfecfd69-c47d-4733-a72f-fd28d970cb1e',1,'Use the board',NULL,'2027-02-28',10,11),
            ('b57a0872-a252-4ebb-bbdc-4c15e9343487','bfecfd69-c47d-4733-a72f-fd28d970cb1e',2,'Try recovery',5,NULL,12,NULL);
         INSERT INTO sprint_items VALUES
            ('4e09c509-ed72-4c67-befc-bf68ad542e3b','d15a44ea-e9ec-47dc-9008-e04cd9f22d0d',1,'Original title','ready'),
            ('b57a0872-a252-4ebb-bbdc-4c15e9343487','d15a44ea-e9ec-47dc-9008-e04cd9f22d0d',0,NULL,NULL);",
    ).unwrap();
}

#[test]
fn version_three_keeps_active_and_closed_sprints_without_assuming_any_work_was_logged() {
    let tmp = tempdir().unwrap();
    let live = tmp.path().join("live");
    fs::create_dir(&live).unwrap();
    legacy_sprints(&live.join(LIVE), false);
    let old = tmp.path().join("sprints.agility");
    legacy_sprints(&old, true);
    let original = fs::read(&old).unwrap();
    let home = Store::open(&live).unwrap().home().unwrap();
    let plans = &home.projects[0].sprints;
    assert_eq!(plans.len(), 2);
    assert!(plans.iter().all(|s| s.sessions.is_empty()));
    assert_eq!(plans[0].goal, "Try recovery");
    assert_eq!(plans[0].started_at, Some(12));
    assert_eq!(
        plans[1].items[0].title_at_end.as_deref(),
        Some("Original title")
    );
    assert_eq!(plans[1].items[0].stage_at_end, Some(Stage::Ready));
    assert_eq!(version(&Connection::open(&copies(&live)[0]).unwrap()), 3);
    let mut store = Store::open(&tmp.path().join("elsewhere")).unwrap();
    let preview = store.preview_restore(&old).unwrap();
    assert_eq!(
        (
            preview.sprints,
            preview.ended_sprints,
            preview.work_sessions
        ),
        (2, 1, 0)
    );
    let restored = store.apply_restore(preview.token).unwrap();
    assert_eq!(plans, &restored.projects[0].sprints);
    assert_eq!(original, fs::read(old).unwrap());
}

#[test]
fn version_four_migration_preserves_both_sides_of_sprint_foreign_keys_and_old_files() {
    let tmp = tempdir().unwrap();
    let live = tmp.path().join("live");
    fs::create_dir(&live).unwrap();
    let incoming = tmp.path().join("prior.agility");
    for (path, portable) in [(&live.join(LIVE), false), (&incoming, true)] {
        legacy_sprints(path, portable);
        let db = Connection::open(path).unwrap();
        db.execute_batch(include_str!("../migrations/004_work_sessions.sql"))
            .unwrap();
        db.execute_batch(
            "PRAGMA user_version = 4;
             INSERT INTO work_sessions VALUES
              ('44dbd9ca-9d99-43ab-8cf0-dddda2aa2527','4e09c509-ed72-4c67-befc-bf68ad542e3b',2,14,'Finished'),
              ('debdb82b-3245-48f9-a1d6-b7fabd9a87d6','b57a0872-a252-4ebb-bbdc-4c15e9343487',4,17,'First'),
              ('982e7a84-ded8-42c7-840d-4cb9ea74d272','b57a0872-a252-4ebb-bbdc-4c15e9343487',6,15,'Second · 東京');",
        ).unwrap();
    }
    let original = fs::read(&incoming).unwrap();
    let home = Store::open(&live).unwrap().home().unwrap();
    let plans = &home.projects[0].sprints;
    assert_eq!(plans.len(), 2);
    assert!(plans.iter().all(|s| s.assessment.is_none()));
    assert_eq!(plans[0].sessions.len(), 2);
    assert_eq!(plans[0].sessions[0].note, "Second · 東京");
    assert_eq!(plans[0].sessions[1].note, "First");
    assert_eq!(plans[1].sessions[0].note, "Finished");
    assert_eq!(
        plans[1].items[0].title_at_end.as_deref(),
        Some("Original title")
    );
    assert!(plans[1].items[0].optional);
    assert_eq!(plans[0].items[0].task_id, ACTIVE);
    assert_eq!(plans[0].items[0].title_at_end, None);
    assert!(home.projects[0].tasks[1].draft.is_some());
    assert_eq!(version(&Connection::open(&copies(&live)[0]).unwrap()), 4);
    assert_eq!(
        Store::open(&live).unwrap().home().unwrap().projects,
        home.projects
    );

    let destination = tmp.path().join("new");
    let mut store = Store::open(&destination).unwrap();
    let preview = store.preview_restore(&incoming).unwrap();
    assert_eq!(
        (
            preview.sprints,
            preview.work_sessions,
            preview.reviews,
            preview.review_drafts
        ),
        (2, 3, 0, 0)
    );
    let restored = store.apply_restore(preview.token).unwrap();
    assert_eq!(plans, &restored.projects[0].sprints);
    assert_eq!(fs::read(&incoming).unwrap(), original);
    let db = Connection::open(destination.join(LIVE)).unwrap();
    assert!(
        !db.prepare("PRAGMA foreign_key_check")
            .unwrap()
            .exists([])
            .unwrap()
    );
}

fn recent_workspace(path: &Path, schema: usize, portable: bool) {
    legacy(path, portable);
    let db = Connection::open(path).unwrap();
    for migration in [
        include_str!("../migrations/002_checklists.sql"),
        include_str!("../migrations/003_sprints.sql"),
        include_str!("../migrations/004_work_sessions.sql"),
        include_str!("../migrations/005_sprint_reviews.sql"),
        include_str!("../migrations/006_search.sql"),
        include_str!("../migrations/007_planning.sql"),
        include_str!("../migrations/008_dependencies.sql"),
        include_str!("../migrations/009_workflows.sql"),
        include_str!("../migrations/010_roadmap.sql"),
        include_str!("../migrations/011_releases.sql"),
        include_str!("../migrations/012_journal.sql"),
        include_str!("../migrations/013_git.sql"),
        include_str!("../migrations/014_cycles.sql"),
    ]
    .iter()
    .take(schema - 1)
    {
        db.execute_batch(migration).unwrap();
    }
    db.pragma_update(None, "user_version", schema as i64)
        .unwrap();
    if schema >= 6 {
        db.execute_batch(
            "INSERT INTO saved_views(id,name,query,project_id,status,kind,priority,label,sort) VALUES ('cecf42c4-e60a-4bca-9835-78a43297f7fe','Test','Active',NULL,'all',NULL,NULL,NULL,'board');
             INSERT INTO task_labels VALUES ('d15a44ea-e9ec-47dc-9008-e04cd9f22d0d',0,'offline');",
        ).unwrap();
    }
    if schema >= 7 {
        db.execute(
            "INSERT INTO task_plans VALUES (?1,'story',NULL,45)",
            [ACTIVE],
        )
        .unwrap();
    }
    if schema >= 8 {
        db.execute_batch(
            "UPDATE saved_views SET availability='blocked';
             INSERT INTO dependencies
                SELECT t.id,p.id,0 FROM tasks t JOIN tasks p ON p.number=3 WHERE t.number=1;
             INSERT INTO blockers SELECT id,'Device needed','Ask the lab' FROM tasks WHERE number=1;
             INSERT INTO acceptance_criteria SELECT id,0,'Runs offline',1 FROM tasks WHERE number=1;"
        ).unwrap();
    }
}

#[test]
fn upgrading_a_schema_eight_workspace_keeps_drafts_and_blocked_work_in_the_original_columns() {
    let dir = tempdir().unwrap();
    let path = dir.path().join(LIVE);
    recent_workspace(&path, 8, false);
    let store = Store::open(dir.path()).unwrap();
    let home = store.home().unwrap();
    let project = &home.projects[0];
    assert_eq!(project.columns, agility::domain::default_columns());
    assert!(project.tasks.iter().all(|t| t.column_id.is_none()));
    let task = &project.tasks[1];
    assert_eq!(task.id, ACTIVE);
    assert_eq!(task.stage, Stage::Testing);
    assert_eq!(task.links.depends_on[0].to_string(), project.tasks[0].id);
    assert_eq!(task.links.unblock, "Ask the lab");
    assert!(task.plan.criteria[0].met);
    assert_eq!(
        task.draft.as_ref().unwrap().fields.next_action,
        "Unconfirmed"
    );
    assert_eq!(home.resume_id.as_deref(), Some(ACTIVE));
    assert_eq!(
        home.views[0].filters.availability,
        Some(agility::domain::Availability::Blocked)
    );
    drop(store);
    let before = copies(dir.path());
    assert_eq!(before.len(), 1);
    assert_eq!(version(&Connection::open(&before[0]).unwrap()), 8);
    assert_eq!(version(&Connection::open(&path).unwrap()), 15);
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.home().unwrap().projects, home.projects);
    assert_eq!(copies(dir.path()), before);
}

#[test]
fn phase_one_upgrade_keeps_custom_columns_and_starts_with_unknown_cycle_history() {
    let dir = tempdir().unwrap();
    let path = dir.path().join(LIVE);
    recent_workspace(&path, 9, false);
    let column = "780ea35e-e846-4cbf-be5e-dff75b4bea61";
    let db = Connection::open(&path).unwrap();
    for (i, c) in agility::domain::default_columns().iter().enumerate() {
        db.execute(
            "INSERT INTO workflow_columns SELECT id, ?1, ?1, ?2, NULL, ?3 FROM projects",
            rusqlite::params![c.id, c.name, i as i64],
        )
        .unwrap();
    }
    db.execute(
        "INSERT INTO workflow_columns SELECT id,?1,'testing','On device',2,5 FROM projects",
        [column],
    )
    .unwrap();
    db.execute(
        "INSERT INTO task_columns SELECT id,project_id,?1 FROM tasks WHERE id=?2",
        [column, ACTIVE],
    )
    .unwrap();
    drop(db);

    let store = Store::open(dir.path()).unwrap();
    let home = store.home().unwrap();
    let project = &home.projects[0];
    let task = project.tasks.iter().find(|t| t.id == ACTIVE).unwrap();
    assert_eq!(task.column_id.unwrap().to_string(), column);
    assert_eq!(project.columns[5].limit, Some(2));
    assert_eq!(
        task.draft.as_ref().unwrap().fields.next_action,
        "Unconfirmed"
    );
    assert_eq!(task.plan.estimate_minutes, Some(45));
    assert_eq!(home.resume_id.as_deref(), Some(ACTIVE));
    assert!(project.tracking_since > 15);
    assert!(project.cycles.is_empty());
    assert!(project.versions.is_empty() && project.retrospectives.is_empty());
    assert!(project.journal.is_empty() && project.git.links.is_empty() && !project.git.connected);
    drop(store);

    let original = copies(dir.path());
    assert_eq!(original.len(), 1);
    let snapshot = Connection::open(&original[0]).unwrap();
    assert_eq!(version(&snapshot), 9);
    assert_eq!(
        snapshot
            .query_row("SELECT column_id FROM task_columns", [], |row| row
                .get::<_, String>(0))
            .unwrap(),
        column
    );
    let reopened = Store::open(dir.path()).unwrap();
    assert_eq!(reopened.home().unwrap().projects, home.projects);
    assert_eq!(copies(dir.path()), original);

    // Share this exact pre-upgrade workspace with the installed-app check.
    // Never replace an existing file, even if the runner is misconfigured.
    if let Some(path) = std::env::var_os("AGILITY_INSTALL_FIXTURE") {
        let mut source = fs::File::open(&original[0]).unwrap();
        let mut target = fs::File::create_new(path).unwrap();
        std::io::copy(&mut source, &mut target).unwrap();
        target.sync_all().unwrap();
    }
}

#[test]
fn recent_backups_preserve_saved_views_and_source_files() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    for schema in 5..=14 {
        let path = tmp.path().join(format!("version-{schema}.agility"));
        recent_workspace(&path, schema, true);
        let bytes = fs::read(&path).unwrap();
        let preview = store.preview_restore(&path).unwrap();
        let result = store.apply_restore(preview.token).unwrap();
        assert_eq!(result.views.len(), usize::from(schema >= 6));
        assert!(result.views.iter().all(|v| v.filters.availability
            == (schema >= 8).then_some(agility::domain::Availability::Blocked)));
        assert_eq!(
            result.projects[0].columns,
            agility::domain::default_columns()
        );
        let task = result.projects[0]
            .tasks
            .iter()
            .find(|task| task.id == ACTIVE)
            .unwrap();
        assert_eq!(task.labels.len(), usize::from(schema >= 6));
        assert_eq!(task.plan.estimate_minutes, (schema >= 7).then_some(45));
        assert_eq!(task.links.depends_on.len(), usize::from(schema >= 8));
        assert_eq!(task.plan.criteria.len(), usize::from(schema >= 8));
        assert_eq!(fs::read(&path).unwrap(), bytes);
    }
}
