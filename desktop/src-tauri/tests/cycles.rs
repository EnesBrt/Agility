#[allow(dead_code)]
mod common;
use agility::{
    domain::{Error, Stage::*, TaskAction},
    storage::Store,
};
use common::*;
use tempfile::tempdir;

#[test]
fn pauses_queue_returns_and_retry_do_not_inflate_throughput() {
    let tmp = tempdir().unwrap();
    let live = tmp.path().join("workspace");
    let mut store = Store::open(&live).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let start = commit(&mut store, movement(a, InProgress, None, None));
    let cycles = &start.projects[0].cycles;
    assert_eq!(cycles.len(), 1);
    assert!(cycles[0].started_at.is_some());
    assert!(cycles[0].completed_at.is_none());
    for stage in [Testing, Ready, InProgress, Testing] {
        let changed = commit(&mut store, movement(a, stage, None, None));
        assert_eq!(&changed.projects[0].cycles, cycles);
    }
    let op = change(&store.home().unwrap().version);
    let finish = movement(a, Done, None, None);
    let done = store.task_action(op.clone(), finish.clone()).unwrap();
    assert_eq!(
        store.task_action(op, finish).unwrap().projects,
        done.projects
    );
    assert_eq!(done.projects[0].cycles.len(), 1);
    assert_eq!(done.projects[0].cycles[0].started_at, cycles[0].started_at);
    assert!(done.projects[0].cycles[0].completed_at.is_some());
    commit(&mut store, movement(b, Done, None, None));
    let reordered = commit(&mut store, movement(b, Done, Some(a), None));
    assert_eq!(reordered.projects[0].cycles.len(), 2);
    assert!(reordered.projects[0].cycles[1].started_at.is_none());
    commit(&mut store, movement(a, Testing, None, None));
    let reopened = commit(&mut store, movement(a, Done, None, None));
    assert_eq!(reopened.projects[0].cycles.len(), 3);
    drop(store);
    let mut store = Store::open(&live).unwrap();
    assert_eq!(store.home().unwrap().projects, reopened.projects);
    let file = tmp.path().join("history.agility");
    store.create_backup(&file).unwrap();
    let token = store.preview_restore(&file).unwrap().token;
    assert_eq!(
        store.apply_restore(token).unwrap().projects,
        reopened.projects
    );
    rusqlite::Connection::open(&file).unwrap().execute("UPDATE task_cycles SET completed_at_ms=NULL WHERE first_rev=(SELECT max(first_rev) FROM task_cycles)",[]).unwrap();
    assert_eq!(
        store.preview_restore(&file).unwrap_err(),
        Error::InvalidBackup
    );
}

#[test]
fn rejected_moves_and_archived_work_never_generate_a_completion() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(tmp.path()).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let start = commit(&mut store, movement(a, Testing, None, None));
    assert_eq!(
        store
            .task_action(change(&start.version), movement(b, Testing, None, None))
            .unwrap_err(),
        Error::FocusConflict
    );
    let checked = commit(
        &mut store,
        TaskAction::SaveCheck {
            id: a,
            check_id: None,
            label: "Test".into(),
        },
    );
    assert_eq!(
        store
            .task_action(change(&checked.version), movement(a, Done, None, None))
            .unwrap_err(),
        Error::PendingChecks
    );
    assert_eq!(
        store.home().unwrap().projects[0].cycles,
        start.projects[0].cycles
    );
    let archived = commit(
        &mut store,
        TaskAction::Archive {
            id: a,
            archived: true,
            proceed_limit: false,
        },
    );
    assert!(archived.projects[0].cycles.is_empty());
    commit(
        &mut store,
        TaskAction::Archive {
            id: a,
            archived: false,
            proceed_limit: false,
        },
    );
    let mut move_to_done = movement(a, Done, None, None);
    if let TaskAction::Move { skip_pending, .. } = &mut move_to_done {
        *skip_pending = true;
    }
    let direct = commit(&mut store, move_to_done);
    assert_eq!(direct.projects[0].cycles.len(), 1);
    assert_eq!(direct.projects[0].cycles[0].started_at, None);
}
#[test]
fn a_cycle_in_progress_cannot_precede_a_later_completion_of_the_same_task() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "One");
    for stage in [InProgress, Done, Ready] {
        commit(&mut store, movement(a, stage, None, None));
    }
    let file = tmp.path().join("history.agility");
    store.create_backup(&file).unwrap();
    rusqlite::Connection::open(&file).unwrap().execute(
        "INSERT INTO task_cycles SELECT first_rev-1,task_id,started_at_ms,NULL FROM task_cycles",
        [],
    ).unwrap();
    assert_eq!(
        store.preview_restore(&file).unwrap_err(),
        Error::InvalidBackup
    );
}
