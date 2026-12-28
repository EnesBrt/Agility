mod common;

use agility::{
    domain::{Error, Finish, Links, NoteChange, Stage, TaskAction},
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn link(id: Uuid, needs: &[Uuid], reason: &str, unblock: &str) -> TaskAction {
    TaskAction::SetLinks {
        id,
        links: Links {
            depends_on: needs.to_vec(),
            reason: reason.into(),
            unblock: unblock.into(),
        },
    }
}

fn rejects(store: &mut Store, action: TaskAction, expected: Error) {
    let before = store.home().unwrap();
    assert_eq!(
        store
            .task_action(change(&before.version), action)
            .unwrap_err(),
        expected
    );
    let after = store.home().unwrap();
    assert_eq!(after.version, before.version);
    assert_eq!(after.projects, before.projects);
    assert_eq!(after.focus_id, before.focus_id);
}

#[test]
fn direct_and_transitive_cycles_duplicate_edges_and_foreign_targets_roll_back() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Client");
    let a = add(&mut store, p, "Release");
    let b = add(&mut store, p, "Test");
    let c = add(&mut store, p, "Build");
    let q = project(&mut store, "Server");
    let foreign = add(&mut store, q, "Outside");
    commit(&mut store, link(a, &[b], "Access", "Ask for a test key"));
    commit(&mut store, link(b, &[c], "", ""));
    for edges in [vec![a], vec![b, b], vec![foreign], vec![Uuid::new_v4()]] {
        rejects(
            &mut store,
            link(a, &edges, "", ""),
            Error::InvalidDependency,
        );
    }
    for (from, to) in [(b, a), (c, b), (c, a)] {
        rejects(
            &mut store,
            link(from, &[to], "", ""),
            Error::DependencyCycle,
        );
    }
    for (reason, unblock) in [
        ("", "Next step"),
        ("two\nlines", ""),
        (" Test", ""),
        ("Test", "nul\0"),
    ] {
        rejects(
            &mut store,
            link(a, &[c], reason, unblock),
            Error::InvalidBlocker,
        );
    }
    let after = commit(
        &mut store,
        link(a, &[c, b], "Updated", "Read notes\nRebuild"),
    );
    let card = after
        .projects
        .iter()
        .flat_map(|p| &p.tasks)
        .find(|t| t.id == a.to_string())
        .unwrap();
    assert_eq!(card.links.depends_on, [c, b]);
}

#[test]
fn completion_releases_only_satisfied_work_and_reopening_blocks_again() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Client");
    let a = add(&mut store, p, "Release");
    let b = add(&mut store, p, "Test");
    let c = add(&mut store, p, "Build");
    commit(
        &mut store,
        link(a, &[b, c], "Review", "Get a second opinion"),
    );
    let start = movement(a, Stage::InProgress, None, None);
    rejects(&mut store, start.clone(), Error::BlockedTask);
    commit(&mut store, movement(b, Stage::Done, None, None));
    commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: c,
            archived: true,
        },
    );
    rejects(&mut store, start.clone(), Error::BlockedTask);
    commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: c,
            archived: false,
        },
    );
    commit(&mut store, movement(c, Stage::Done, None, None));
    rejects(&mut store, start.clone(), Error::BlockedTask);
    commit(&mut store, link(a, &[b, c], "", ""));
    let started = commit(&mut store, start);
    assert_eq!(started.focus_id, Some(a.to_string()));
    finish(
        &mut store,
        a,
        Finish::Save {
            note: NoteChange::Keep,
            pause: true,
        },
    );
    commit(&mut store, movement(c, Stage::Ready, None, None));
    rejects(
        &mut store,
        TaskAction::Resume {
            id: a,
            confirm_focus: None,
            proceed_blocked: false,
        },
        Error::BlockedTask,
    );
    let active = commit(
        &mut store,
        TaskAction::Resume {
            id: a,
            confirm_focus: None,
            proceed_blocked: true,
        },
    );
    assert_eq!(active.focus_id, Some(a.to_string()));
    commit(
        &mut store,
        TaskAction::SaveCheck {
            id: a,
            check_id: None,
            label: "Verify".into(),
        },
    );
    let mut complete = movement(a, Stage::Done, None, None);
    rejects(&mut store, complete.clone(), Error::BlockedTask);
    if let TaskAction::Move {
        proceed_blocked, ..
    } = &mut complete
    {
        *proceed_blocked = true;
    }
    rejects(&mut store, complete.clone(), Error::PendingChecks);
    if let TaskAction::Move { skip_pending, .. } = &mut complete {
        *skip_pending = true;
    }
    let request = change(&store.home().unwrap().version);
    let done = store
        .task_action(request.clone(), complete.clone())
        .unwrap();
    assert_eq!(
        store.task_action(request, complete).unwrap().version,
        done.version
    );
    assert_eq!(done.focus_id, None);
    let released = done.projects[0]
        .tasks
        .iter()
        .find(|t| t.id == a.to_string())
        .unwrap();
    assert_eq!(released.stage, Stage::Done);
    assert_eq!(released.links.depends_on, [b, c]);
}

#[test]
fn archived_targets_can_be_removed_and_cyclic_backups_never_load() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    let mut store = Store::open(&root).unwrap();
    let p = project(&mut store, "Client");
    let a = add(&mut store, p, "Release");
    let b = add(&mut store, p, "Test");
    let c = add(&mut store, p, "Build");
    commit(&mut store, link(a, &[b], "Test device", "Check tomorrow"));
    commit(&mut store, link(b, &[c], "", ""));
    let before = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: c,
            archived: true,
        },
    );
    drop(store);
    let mut store = Store::open(&root).unwrap();
    let reopened = store.home().unwrap();
    assert_eq!(reopened.projects, before.projects);
    assert_eq!(reopened.version.revision, before.version.revision);
    rejects(&mut store, link(a, &[c], "", ""), Error::InvalidDependency);
    for (n, sql) in [
        format!("INSERT INTO dependencies VALUES ('{c}','{a}',0)"),
        "UPDATE dependencies SET position=2".into(),
        "UPDATE blockers SET reason='Wrong'||char(10)||'line'".into(),
    ]
    .into_iter()
    .enumerate()
    {
        let file = tmp.path().join(format!("bad-{n}.agility"));
        store.create_backup(&file).unwrap();
        Connection::open(&file)
            .unwrap()
            .execute_batch(&sql)
            .unwrap();
        assert_eq!(
            store.preview_restore(&file).unwrap_err(),
            Error::InvalidBackup
        );
        assert_eq!(store.home().unwrap().version, reopened.version);
    }
    commit(&mut store, link(b, &[c], "Blocked", "Restore the build"));
    commit(&mut store, link(b, &[], "", ""));
    commit(&mut store, movement(b, Stage::InProgress, None, None));
}
