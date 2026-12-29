//! Exercise a large, deeply linked project through the same open, read,
//! write, backup, restore and recovery paths used by the desktop.
#[allow(dead_code)]
mod common;

use agility::{
    domain::{Error, Stage},
    storage::Store,
};
use rusqlite::{Connection, params};
use std::{fs, path::Path, time::Instant};
use tempfile::tempdir;
use uuid::Uuid;

const COUNT: usize = 5_000;

fn populate(root: &Path) {
    let id = common::project(&mut Store::open(root).unwrap(), "Atlas").to_string();
    // Batch only the setup. Every operation under test uses Store.
    let mut db = Connection::open(root.join("workspace.sqlite3")).unwrap();
    let tx = db.transaction().unwrap();
    {
        let mut task = tx
            .prepare(
                "INSERT INTO tasks (id,project_id,number,title,description,position,created_at_ms)
            VALUES (?1,?2,?3,?4,'Verify an offline import and record the result.',?5,?6)",
            )
            .unwrap();
        let mut label = tx
            .prepare("INSERT INTO task_labels VALUES (?1,0,'desktop')")
            .unwrap();
        let mut dependency = tx
            .prepare("INSERT INTO dependencies VALUES (?1,?2,0)")
            .unwrap();
        let mut previous = None;
        for i in 1..=COUNT as i64 {
            let key = Uuid::new_v4().to_string();
            task.execute(params![
                &key,
                &id,
                i,
                format!("Verify import {i}"),
                i - 1,
                1_700_000_000_000_i64 + i
            ])
            .unwrap();
            label.execute([&key]).unwrap();
            if let Some(parent) = previous {
                dependency.execute(params![&key, parent]).unwrap();
            }
            previous = Some(key);
        }
    }
    tx.execute("UPDATE projects SET next_task_no=?1", [COUNT as i64 + 1])
        .unwrap();
    tx.execute("UPDATE workspace_meta SET revision=?1", [COUNT as i64 + 1])
        .unwrap();
    tx.commit().unwrap();
}

#[test]
fn deep_project_preserves_every_card_and_link_through_reorder_restore_and_undo() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    populate(&root);
    let start = Instant::now();
    let mut store = Store::open(&root).unwrap();
    let before = store.home().unwrap();
    let opened = start.elapsed();
    let cards = &before.projects[0].tasks;
    assert_eq!(cards.len(), COUNT);
    assert!(cards[0].links.depends_on.is_empty());
    for pair in cards.windows(2) {
        assert_eq!(
            pair[1].links.depends_on,
            [Uuid::parse_str(&pair[0].id).unwrap()]
        );
        assert_eq!(pair[1].labels, ["desktop"]);
    }
    let file = tmp.path().join("Atlas.agility");
    let start = Instant::now();
    store.create_backup(&file).unwrap();
    let saved = start.elapsed();
    let bytes = fs::read(&file).unwrap();
    let start = Instant::now();
    let action = common::movement(
        cards[COUNT - 1].id.parse().unwrap(),
        Stage::Backlog,
        Some(cards[0].id.parse().unwrap()),
        None,
    );
    let moved = store
        .task_action(common::change(&before.version), action)
        .unwrap();
    let changed = start.elapsed();
    let order = &moved.projects[0].tasks;
    assert_eq!(order[0], cards[COUNT - 1]);
    assert_eq!(order[1..], cards[..COUNT - 1]);
    let broken = tmp.path().join("partial.agility");
    fs::write(&broken, &bytes[..bytes.len() / 2]).unwrap();
    assert_eq!(
        store.preview_restore(&broken).unwrap_err(),
        Error::InvalidBackup
    );
    assert_eq!(store.home().unwrap().version, moved.version);
    assert!(store.list_recovery().unwrap().is_empty());

    let start = Instant::now();
    let preview = store.preview_restore(&file).unwrap();
    assert_eq!(preview.tasks, COUNT as i64);
    let restored = store.apply_restore(preview.token).unwrap();
    let imported = start.elapsed();
    assert_eq!(restored.projects, before.projects);
    assert_eq!(fs::read(&file).unwrap(), bytes);
    drop(store);
    let mut store = Store::open(&root).unwrap();
    assert_eq!(store.home().unwrap().projects, before.projects);
    let history = store.list_recovery().unwrap();
    assert_eq!(history.len(), 1);
    let undo = store.preview_recovery(history[0].id).unwrap();
    assert_eq!(
        store.apply_restore(undo.token).unwrap().projects,
        moved.projects
    );
    drop(store);
    assert_eq!(
        Store::open(&root).unwrap().home().unwrap().projects,
        moved.projects
    );
    eprintln!(
        "{COUNT} tasks, {} links, {} backup bytes. Open/read {opened:.2?}, reorder/read {changed:.2?}, backup {saved:.2?}, preview/restore {imported:.2?}.",
        COUNT - 1,
        bytes.len()
    );
}
