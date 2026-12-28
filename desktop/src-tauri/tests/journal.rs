#[allow(dead_code)]
mod common;
use agility::{
    domain::{EntryInput, Error, JournalAction, JournalKind, TaskAction},
    storage::Store,
};
use common::*;
use tempfile::tempdir;
use uuid::Uuid;

fn entry(p: Uuid, id: Option<Uuid>, task_id: Option<Uuid>, title: &str) -> TaskAction {
    TaskAction::Journal {
        project_id: p,
        action: JournalAction::Save {
            id,
            entry: EntryInput {
                category: JournalKind::Decision,
                title: title.into(),
                body: "Offline first\nÇevrimdışı".into(),
                task_id,
            },
        },
    }
}
fn remove(project_id: Uuid, id: Uuid) -> TaskAction {
    TaskAction::Journal {
        project_id,
        action: JournalAction::Remove { id },
    }
}

#[test]
fn journal_links_are_project_local_retryable_and_archivable() {
    let dir = tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Search");
    let other = project(&mut store, "Another");
    let b = add(&mut store, other, "Task");
    let request = change(&store.home().unwrap().version);
    let create = entry(p, None, Some(a), "SQLite");
    let saved = store.task_action(request.clone(), create.clone()).unwrap();
    assert!(saved.projects[0].journal.is_empty());
    let original = &saved.projects[1].journal[0];
    let id = original.id;
    assert_eq!(
        store.task_action(request, create).unwrap().projects,
        saved.projects
    );
    for (action, error) in [
        (entry(p, None, Some(b), "Other"), Error::InvalidTask),
        (entry(p, Some(id), None, " "), Error::InvalidJournal),
        (
            entry(other, Some(id), None, "Cross project"),
            Error::InvalidJournal,
        ),
        (remove(other, id), Error::InvalidJournal),
    ] {
        assert_eq!(
            store
                .task_action(change(&saved.version), action)
                .unwrap_err(),
            error
        );
    }
    let updated = commit(&mut store, entry(p, Some(id), None, "SQLite works"));
    assert_eq!(
        updated.projects[1].journal[0].created_at,
        original.created_at
    );
    assert!(updated.projects[1].journal[0].entry.task_id.is_none());
    let archived = store
        .set_project_archived(change(&updated.version), p, true)
        .unwrap();
    assert_eq!(
        store
            .task_action(change(&archived.version), remove(p, id))
            .unwrap_err(),
        Error::InvalidProject
    );
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    let reopened = store.home().unwrap();
    assert_eq!(reopened.archived_projects, archived.archived_projects);
    store
        .set_project_archived(change(&reopened.version), p, false)
        .unwrap();
    let deleted = commit(&mut store, remove(p, id));
    assert!(deleted.projects.iter().all(|p| p.journal.is_empty()));
}

#[test]
fn journal_backup_rejects_links_into_other_projects_and_dates_out_of_range() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    let q = project(&mut store, "Other");
    let b = add(&mut store, q, "Foreign");
    let before = commit(&mut store, entry(p, None, None, "Why"));
    for (i, sql) in [
        format!("UPDATE journal_entries SET task_id='{b}'"),
        "UPDATE journal_entries SET created_at_ms=9223372036854775806".into(),
    ]
    .iter()
    .enumerate()
    {
        let path = tmp.path().join(format!("invalid-{i}.agility"));
        store.create_backup(&path).unwrap();
        rusqlite::Connection::open(&path)
            .unwrap()
            .execute(sql, [])
            .unwrap();
        assert_eq!(
            store.preview_restore(&path).unwrap_err(),
            Error::InvalidBackup
        );
    }
    assert_eq!(store.home().unwrap().projects, before.projects);
}
