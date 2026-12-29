use std::fs;

use agility::{
    domain::{Appearance, Change, Error, Home, ProjectInput},
    storage::Store,
};
use rusqlite::{Connection, params};
use tempfile::tempdir;
use uuid::Uuid;

fn change(home: &Home) -> Change {
    Change {
        version: home.version.clone(),
        operation_id: Uuid::new_v4(),
    }
}

fn input(name: &str) -> ProjectInput {
    ProjectInput {
        id: None,
        name: name.into(),
        goal: "Ship the first version".into(),
        definition: None,
    }
}

#[test]
fn offline_first_run_reopens_with_new_session_and_persistent_settings() {
    let root = tempdir().unwrap();
    let path = root.path().join("Agilité – 🪁");
    let mut store = Store::open(&path).unwrap();
    let empty = store.home().unwrap();
    assert_eq!(empty.appearance, Appearance::System);
    assert_eq!(empty.version.revision, "0");
    assert!(empty.projects.is_empty() && !empty.has_recovery);
    let first = store
        .save_project(change(&empty), input("  Agility "))
        .unwrap();
    assert_eq!(first.projects[0].name, "Agility");
    assert_eq!(first.projects[0].code, "AG");
    assert_eq!(first.version.revision, "1");
    store.set_appearance(Appearance::Dark).unwrap();
    assert!(matches!(Store::open(&path), Err(Error::Busy)));
    drop(store);

    let mut store = Store::open(&path).unwrap();
    let reopened = store.home().unwrap();
    assert_eq!(reopened.projects, first.projects);
    assert_eq!(reopened.appearance, Appearance::Dark);
    assert_eq!(reopened.version.revision, first.version.revision);
    assert_ne!(reopened.version.session, first.version.session);
    assert_eq!(
        store
            .save_project(change(&first), input("Old session"))
            .unwrap_err(),
        Error::StaleWorkspace
    );
}

#[test]
fn project_validation_retry_and_recency_are_atomic() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let empty = store.home().unwrap();
    assert_eq!(
        store
            .save_project(change(&empty), input(" \u{2003} "))
            .unwrap_err(),
        Error::InvalidProject
    );
    let request = change(&empty);
    let first = store
        .save_project(request.clone(), input("Agility"))
        .unwrap();
    let replay = store.save_project(request, input("Agility")).unwrap();
    assert_eq!(first.projects, replay.projects);
    assert_eq!(first.version, replay.version);
    assert_eq!(
        store
            .save_project(change(&empty), input("Stale"))
            .unwrap_err(),
        Error::StaleWorkspace
    );
    let second = store.save_project(change(&first), input("Agenda")).unwrap();
    assert_eq!(second.projects[0].code, "AG2");
    let id = Uuid::parse_str(&first.projects[0].id).unwrap();
    let edit = ProjectInput {
        id: Some(id),
        name: "Water".into(),
        goal: "Keep it\nsimple".into(),
        definition: None,
    };
    let updated = store.save_project(change(&second), edit).unwrap();
    assert_eq!(updated.projects[1].name, "Water");
    assert_eq!(updated.projects[1].id, id.to_string());
    assert_eq!(updated.projects[1].code, "AG");
    let active = store.open_project(change(&updated), id).unwrap();
    assert_eq!(active.projects.len(), 2);
    assert_eq!(active.projects[0].name, "Water");

    let db = Connection::open(root.path().join("workspace.sqlite3")).unwrap();
    db.execute_batch("BEGIN IMMEDIATE").unwrap();
    let pending = change(&active);
    assert_eq!(
        store
            .save_project(pending.clone(), input("Retry"))
            .unwrap_err(),
        Error::Busy
    );
    db.execute_batch("ROLLBACK").unwrap();
    assert_eq!(store.home().unwrap().version, active.version);
    assert_eq!(
        store
            .save_project(pending, input("Retry"))
            .unwrap()
            .projects
            .len(),
        3
    );
}

#[test]
fn missing_foreign_broken_or_newer_database_is_never_reinitialized() {
    let root = tempdir().unwrap();
    let db_file = root.path().join("workspace.sqlite3");
    drop(Store::open(root.path()).unwrap());
    {
        let db = Connection::open(&db_file).unwrap();
        db.pragma_update(None, "user_version", 99).unwrap();
    }
    let newer = fs::read(&db_file).unwrap();
    assert!(matches!(Store::open(root.path()), Err(Error::NewerVersion)));
    assert_eq!(newer, fs::read(&db_file).unwrap());
    fs::remove_file(&db_file).unwrap();
    let waiting = Store::open(root.path()).unwrap();
    assert!(matches!(waiting.home(), Err(Error::MissingWorkspace)));
    drop(waiting);
    assert!(!db_file.exists());
    for data in [b"not a sqlite file".as_slice(), b""] {
        fs::write(&db_file, data).unwrap();
        assert!(Store::open(root.path()).is_err());
        assert_eq!(fs::read(&db_file).unwrap(), data);
    }
    let db = Connection::open(&db_file).unwrap();
    db.execute_batch("CREATE TABLE other_app(id INTEGER);")
        .unwrap();
    drop(db);
    let foreign = fs::read(&db_file).unwrap();
    assert!(matches!(
        Store::open(root.path()),
        Err(Error::InvalidWorkspace)
    ));
    assert_eq!(foreign, fs::read(&db_file).unwrap());
}

#[test]
fn verified_restore_is_pinned_to_the_preview_and_preserves_device_preferences() {
    let tmp = tempdir().unwrap();
    let file = tmp.path().join("backup ü.agility");
    let mut source = Store::open(&tmp.path().join("from")).unwrap();
    source.set_appearance(Appearance::Dark).unwrap();
    let incoming = source
        .save_project(change(&source.home().unwrap()), input("Türkiye"))
        .unwrap();
    source.create_backup(&file).unwrap();
    assert_eq!(
        source.create_backup(&file).unwrap_err(),
        Error::BackupExists
    );
    let portable = Connection::open(&file).unwrap();
    assert_eq!(
        portable
            .query_row("SELECT count(*) FROM device_settings", [], |r| r
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
    drop(portable);

    let target = tmp.path().join("to");
    let mut store = Store::open(&target).unwrap();
    let home = store.set_appearance(Appearance::Light).unwrap();
    let prior = store
        .save_project(change(&home), input("Bookmarks"))
        .unwrap();
    let preview = store.preview_restore(&file).unwrap();
    assert_eq!((preview.projects, preview.tasks), (1, 0));
    store.cancel_restore(preview.token);
    assert_eq!(
        store.apply_restore(preview.token).unwrap_err(),
        Error::StaleWorkspace
    );
    assert!(!store.home().unwrap().has_recovery);
    let confirmed = store.preview_restore(&file).unwrap();
    fs::write(&file, b"changed outside the app").unwrap();
    let restored = store.apply_restore(confirmed.token).unwrap();
    assert_eq!(restored.appearance, Appearance::Light);
    assert_eq!(restored.projects, incoming.projects);
    assert_ne!(restored.version.session, prior.version.session);
    assert!(restored.has_recovery);
    drop(store);

    let mut store = Store::open(&target).unwrap();
    let id = store.list_recovery().unwrap()[0].id;
    let recovery = store.preview_recovery(id).unwrap();
    let recovered = store.apply_restore(recovery.token).unwrap();
    assert_eq!(recovered.projects, prior.projects);
    assert_eq!(recovered.appearance, Appearance::Light);
}

#[test]
fn canceled_stale_and_invalid_backups_leave_work_untouched() {
    let root = tempdir().unwrap();
    let path = root.path().join("live");
    let mut store = Store::open(&path).unwrap();
    let file = root.path().join("before.agility");
    store.create_backup(&file).unwrap();
    let pending = store.preview_restore(&file).unwrap();
    let before = store
        .save_project(change(&store.home().unwrap()), input("Keep me"))
        .unwrap();
    assert_eq!(
        store.apply_restore(pending.token).unwrap_err(),
        Error::StaleWorkspace
    );
    let empty = fs::read(&file).unwrap();
    for sql in [
        "PRAGMA user_version = 99",
        "PRAGMA application_id = 1",
        "CREATE TABLE unexpected(x TEXT)",
        "UPDATE workspace_meta SET snapshot_at_ms = NULL",
        "INSERT INTO device_settings(singleton) VALUES(1)",
        "PRAGMA foreign_keys = OFF; INSERT INTO resume_notes VALUES ('orphan', 'result', '', '', 1)",
    ] {
        fs::write(&file, &empty).unwrap();
        let db = Connection::open(&file).unwrap();
        db.execute_batch(sql).unwrap();
        drop(db);
        assert!(store.preview_restore(&file).is_err(), "{sql}");
        assert_eq!(before.version, store.home().unwrap().version);
    }
    fs::write(&file, &empty[..empty.len() / 2]).unwrap();
    assert!(store.preview_restore(&file).is_err());
    assert_eq!(before.projects, store.home().unwrap().projects);
}

#[test]
fn state_and_notes_survive_transfer_while_a_draft_blocks_it() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("live");
    let file = tmp.path().join("snapshot.agility");
    let mut store = Store::open(&path).unwrap();
    let project = store
        .save_project(change(&store.home().unwrap()), input("Agility"))
        .unwrap();
    let t = Uuid::new_v4().to_string();
    let db = Connection::open(path.join("workspace.sqlite3")).unwrap();
    db.execute("UPDATE projects SET next_task_no = 2", [])
        .unwrap();
    db.execute("INSERT INTO tasks(id,project_id,number,title,stage,position,last_focus_rev,last_focus_at_ms,created_at_ms,checks_started)
                 VALUES (?1,?2,1,'Search','in_progress',0,1,12,10,1)", params![t, project.projects[0].id]).unwrap();
    db.execute(
        "INSERT INTO resume_notes VALUES (?1,'Tested','Resume here','Z:\\missing.txt',14)",
        [&t],
    )
    .unwrap();
    db.execute(
        "INSERT INTO note_drafts VALUES (?1,'','Private draft','',15)",
        [&t],
    )
    .unwrap();
    assert_eq!(store.create_backup(&file).unwrap_err(), Error::PendingDraft);
    assert!(!file.exists());
    db.execute("DELETE FROM note_drafts", []).unwrap();
    store.create_backup(&file).unwrap();
    let data = fs::read(&file).unwrap();
    assert!(!data.windows(13).any(|bytes| bytes == b"Private draft"));
    db.execute(
        "INSERT INTO note_drafts VALUES (?1,'','New draft','',18)",
        [&t],
    )
    .unwrap();
    assert_eq!(
        store.preview_restore(&file).unwrap_err(),
        Error::PendingDraft
    );
    let target = tmp.path().join("other");
    let mut other = Store::open(&target).unwrap();
    let preview = other.preview_restore(&file).unwrap();
    assert_eq!(preview.tasks, 1);
    other.apply_restore(preview.token).unwrap();
    drop(other);
    let result = Connection::open(target.join("workspace.sqlite3")).unwrap();
    let restored = result.query_row(
        "SELECT stage, position, next_action, reference FROM tasks JOIN resume_notes ON id = task_id WHERE id = ?1",
        [&t], |r| Ok((r.get::<_,String>(0)?, r.get::<_,i64>(1)?, r.get::<_,String>(2)?, r.get::<_,String>(3)?))
    ).unwrap();
    assert_eq!(
        restored,
        (
            "in_progress".into(),
            0,
            "Resume here".into(),
            "Z:\\missing.txt".into()
        )
    );
}

#[test]
fn missing_workspace_only_returns_after_a_confirmed_verified_restore() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    let file = tmp.path().join("copy.agility");
    let mut source = Store::open(&root).unwrap();
    let before = source
        .save_project(change(&source.home().unwrap()), input("Keep me"))
        .unwrap();
    source.create_backup(&file).unwrap();
    drop(source);
    let live = root.join("workspace.sqlite3");
    fs::remove_file(&live).unwrap();
    let mut waiting = Store::open(&root).unwrap();
    assert_eq!(waiting.home().unwrap_err(), Error::MissingWorkspace);
    assert_eq!(
        waiting.set_appearance(Appearance::Light).unwrap_err(),
        Error::MissingWorkspace
    );
    let canceled = waiting.preview_restore(&file).unwrap();
    waiting.cancel_restore(canceled.token);
    assert!(!live.exists());
    let preview = waiting.preview_restore(&file).unwrap();
    fs::write(&live, b"returned").unwrap();
    assert_eq!(
        waiting.apply_restore(preview.token).unwrap_err(),
        Error::StaleWorkspace
    );
    assert_eq!(fs::read(&live).unwrap(), b"returned");
    fs::remove_file(&live).unwrap();
    let restored = waiting.apply_restore(preview.token).unwrap();
    assert_eq!(restored.projects, before.projects);
    assert!(!restored.has_recovery);
    drop(waiting);
    assert_eq!(
        Store::open(&root).unwrap().home().unwrap().projects,
        before.projects
    );
}

#[test]
fn older_recovery_survives_a_damaged_latest_copy_and_a_missing_workspace() {
    let tmp = tempdir().unwrap();
    let target = tmp.path().join("live");
    let mut store = Store::open(&target).unwrap();
    let empty = tmp.path().join("empty.agility");
    store.create_backup(&empty).unwrap();
    let mut copies = Vec::new();
    for name in ["First", "Second", "Third"] {
        store
            .save_project(change(&store.home().unwrap()), input(name))
            .unwrap();
        let preview = store.preview_restore(&empty).unwrap();
        assert_eq!(preview.first_project, None);
        let replaced = store.apply_restore(preview.token).unwrap();
        let replay = store.apply_restore(preview.token).unwrap();
        assert_eq!(replay.version, replaced.version);
        let history = store.list_recovery().unwrap();
        assert_eq!(history.len(), copies.len() + 1);
        copies.push(history[0].id);
    }

    let dir = target.join("recovery");
    let latest = store.list_recovery().unwrap().remove(0);
    fs::write(
        dir.join(format!("{:020}-{}.agility", latest.created_at, latest.id)),
        b"damaged",
    )
    .unwrap();
    fs::write(dir.join("unrelated.agility"), b"leave this alone").unwrap();
    assert_eq!(store.list_recovery().unwrap().len(), 3);
    let prior = store.preview_recovery(copies[1]).unwrap();
    assert_eq!(prior.first_project.as_deref(), Some("Second"));
    assert_eq!(
        store.preview_recovery(Uuid::new_v4()).unwrap_err(),
        Error::InvalidBackup
    );
    assert_eq!(
        store.apply_restore(prior.token).unwrap_err(),
        Error::StaleWorkspace
    );
    assert_eq!(
        store.preview_recovery(copies[2]).unwrap_err(),
        Error::InvalidBackup
    );
    assert!(store.home().unwrap().projects.is_empty());
    drop(store);

    let live = target.join("workspace.sqlite3");
    fs::remove_file(&live).unwrap();
    let mut store = Store::open(&target).unwrap();
    assert_eq!(store.home().unwrap_err(), Error::MissingWorkspace);
    let history = store.list_recovery().unwrap();
    assert!(
        history
            .windows(2)
            .all(|w| w[0].created_at > w[1].created_at)
    );
    let pending = store.preview_recovery(copies[0]).unwrap();
    store.cancel_restore(pending.token);
    assert!(!live.exists());
    let pending = store.preview_recovery(copies[0]).unwrap();
    assert_eq!(
        store.apply_restore(pending.token).unwrap().projects[0].name,
        "First"
    );
    assert_eq!(store.list_recovery().unwrap().len(), 3);
}

#[test]
fn invalid_destinations_and_unavailable_history_never_replace_live_work() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("live");
    let mut store = Store::open(&path).unwrap();
    let snapshot = tmp.path().join("snapshot.agility");
    store.create_backup(&snapshot).unwrap();
    let nested = path.join("nested");
    fs::create_dir(&nested).unwrap();
    for folder in [&path, &nested] {
        let file = folder.join("unsafe.agility");
        assert_eq!(
            store.create_backup(&file).unwrap_err(),
            Error::BackupLocation
        );
        assert!(!file.exists());
    }
    assert_eq!(
        store
            .create_backup(&tmp.path().join("wrong.txt"))
            .unwrap_err(),
        Error::BackupExtension
    );
    for suffix in ["-journal", "-wal", "-shm"] {
        let sidecar = tmp.path().join(format!("snapshot.agility{suffix}"));
        fs::write(&sidecar, b"left over").unwrap();
        assert_eq!(
            store.preview_restore(&snapshot).unwrap_err(),
            Error::InvalidBackup
        );
        fs::remove_file(&sidecar).unwrap();
    }
    let orphan = tmp.path().join("orphan.agility");
    fs::write(tmp.path().join("orphan.agility-journal"), b"incomplete").unwrap();
    assert_eq!(
        store.create_backup(&orphan).unwrap_err(),
        Error::BackupExists
    );
    assert!(!orphan.exists());

    // A regular file in place of the private directory blocks restore, not Home.
    fs::write(path.join("recovery"), b"obstruction").unwrap();
    let before = store
        .save_project(change(&store.home().unwrap()), input("Still here"))
        .unwrap();
    let pending = store.preview_restore(&snapshot).unwrap();
    assert!(store.apply_restore(pending.token).is_err());
    assert_eq!(store.home().unwrap().projects, before.projects);
    assert_eq!(store.home().unwrap().version, before.version);
    assert_eq!(fs::read(path.join("recovery")).unwrap(), b"obstruction");
    fs::remove_file(path.join("recovery")).unwrap();
    let after = store.apply_restore(pending.token).unwrap();
    assert!(after.projects.is_empty());
    assert_eq!(store.list_recovery().unwrap().len(), 1);
}

#[test]
fn returning_workspace_and_orphan_journals_require_a_fresh_recovery_decision() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    let file = tmp.path().join("sample.agility");
    let db = root.join("workspace.sqlite3");
    let parked = tmp.path().join("parked");
    let journal = root.join("workspace.sqlite3-journal");
    let mut store = Store::open(&root).unwrap();
    let start = store.home().unwrap();
    store.check_restore_base(Some(&start.version)).unwrap();
    store.save_project(change(&start), input("Keep")).unwrap();
    assert_eq!(
        store.check_restore_base(Some(&start.version)).unwrap_err(),
        Error::StaleWorkspace
    );
    store.create_backup(&file).unwrap();
    drop(store);

    fs::rename(&db, &parked).unwrap();
    let mut store = Store::open(&root).unwrap();
    store.check_restore_base(None).unwrap();
    let token = store.preview_restore(&file).unwrap().token;
    fs::write(&journal, b"interrupted").unwrap();
    assert_eq!(
        store.apply_restore(token).unwrap_err(),
        Error::InvalidWorkspace
    );
    assert!(!db.exists());
    assert_eq!(fs::read(&journal).unwrap(), b"interrupted");
    fs::remove_file(&journal).unwrap();
    fs::rename(parked, &db).unwrap();
    assert_eq!(
        store.check_restore_base(None).unwrap_err(),
        Error::StaleWorkspace
    );
    drop(store);
    let reopened = Store::open(&root).unwrap();
    assert_eq!(
        reopened.check_restore_base(None).unwrap_err(),
        Error::StaleWorkspace
    );
    assert_eq!(reopened.home().unwrap().projects[0].name, "Keep");
}
