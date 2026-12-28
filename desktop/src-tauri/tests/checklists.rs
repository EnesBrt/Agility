mod common;

use agility::{
    domain::{
        CheckStatus::{self, *},
        Error, Finish, Home, NoteChange, ProjectInput,
        Stage::*,
        Task,
        TaskAction::{self, *},
    },
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn card(home: &Home, id: Uuid) -> &Task {
    home.projects
        .iter()
        .flat_map(|p| &p.tasks)
        .find(|t| t.id == id.to_string())
        .unwrap()
}

fn definition(id: Uuid, labels: &[&str]) -> ProjectInput {
    ProjectInput {
        id: Some(id),
        name: "Agility".into(),
        goal: "Ship".into(),
        definition: Some(labels.iter().map(|s| s.to_string()).collect()),
    }
}

fn define(store: &mut Store, id: Uuid, labels: &[&str]) -> Home {
    store
        .save_project(
            change(&store.home().unwrap().version),
            definition(id, labels),
        )
        .unwrap()
}

fn custom(id: Uuid, label: &str) -> TaskAction {
    SaveCheck {
        id,
        check_id: None,
        label: label.into(),
    }
}

fn mark(home: &Home, id: Uuid, index: usize, status: CheckStatus) -> TaskAction {
    SetCheck {
        id,
        check_id: card(home, id).checks[index].id.parse().unwrap(),
        status,
    }
}

fn finish_skipping(id: Uuid) -> TaskAction {
    Move {
        column_id: None,
        proceed_limit: false,
        proceed_blocked: false,
        id,
        stage: Done,
        before: None,
        confirm_focus: None,
        skip_pending: true,
    }
}

fn rejected(store: &mut Store, action: TaskAction, error: Error) {
    let before = store.home().unwrap();
    assert_eq!(
        store
            .task_action(change(&before.version), action)
            .unwrap_err(),
        error
    );
    let after = store.home().unwrap();
    assert_eq!(before.projects, after.projects);
    assert_eq!(before.archived_projects, after.archived_projects);
    assert_eq!(before.version, after.version);
    assert_eq!(before.focus_id, after.focus_id);
}

#[test]
fn first_start_snapshots_in_order_and_only_an_explicit_move_finishes_the_task() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Agility");
    define(&mut store, p, &["Old"]);
    let id = add(&mut store, p, "First");
    let other = add(&mut store, p, "Second");
    let ready = commit(&mut store, movement(id, Ready, None, None));
    assert!(!card(&ready, id).checks_started);
    assert!(card(&ready, id).checks.is_empty());
    define(&mut store, p, &["  Tests pass ", "Manual review"]);
    let first = commit(&mut store, movement(id, InProgress, None, None));
    let task = card(&first, id);
    assert!(task.checks_started && task.checks.iter().all(|check| check.from_project));
    assert_eq!(
        task.checks
            .iter()
            .map(|check| check.label.as_str())
            .collect::<Vec<_>>(),
        ["Tests pass", "Manual review"]
    );
    rejected(
        &mut store,
        movement(other, Testing, None, None),
        Error::FocusConflict,
    );
    let edited = define(&mut store, p, &["New"]);
    assert_eq!(card(&edited, id), task);
    let partial = commit(&mut store, mark(&first, id, 0, Passed));
    rejected(
        &mut store,
        movement(id, Done, None, None),
        Error::PendingChecks,
    );
    let passed = commit(&mut store, mark(&partial, id, 1, Passed));
    assert_eq!(card(&passed, id).stage, InProgress);
    assert_eq!(passed.focus_id, Some(id.to_string()));
    let done = commit(&mut store, movement(id, Done, None, None));
    assert_eq!(done.focus_id, None);
    assert_eq!(done.projects[0].open_count, 1);
    rejected(&mut store, mark(&done, id, 0, Pending), Error::InvalidTask);
    rejected(&mut store, custom(id, "Late"), Error::InvalidTask);
    let reopened = commit(&mut store, movement(id, Testing, None, None));
    assert_eq!(card(&reopened, id).checks, card(&passed, id).checks);
    let paused = finish(
        &mut store,
        id,
        Finish::Save {
            note: NoteChange::Keep,
            pause: true,
        },
    );
    assert_eq!(paused.focus_id, None);
    let next = commit(&mut store, movement(other, Testing, None, None));
    assert_eq!(card(&next, other).checks[0].label, "New");
    assert_eq!(card(&next, id).checks, card(&passed, id).checks);
    drop(store);
    assert_eq!(
        Store::open(root.path()).unwrap().home().unwrap().projects,
        next.projects
    );
}

#[test]
fn direct_done_rolls_back_until_confirmed_and_skips_only_pending_checks() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Agility");
    define(&mut store, p, &["Tests", "Manual"]);
    let id = add(&mut store, p, "One");
    let personal = commit(&mut store, custom(id, " Manual "));
    let passed = commit(&mut store, mark(&personal, id, 0, Passed));
    commit(&mut store, custom(id, "Keyboard"));
    rejected(
        &mut store,
        movement(id, Done, None, None),
        Error::PendingChecks,
    );
    let before = store.home().unwrap();
    assert!(!card(&before, id).checks_started);
    let request = change(&before.version);
    let done = store
        .task_action(request.clone(), finish_skipping(id))
        .unwrap();
    let replay = store.task_action(request, finish_skipping(id)).unwrap();
    assert_eq!(replay.projects, done.projects);
    assert_eq!(replay.version, done.version);
    let checks = &card(&done, id).checks;
    assert_eq!(checks.len(), 3);
    assert_eq!(checks[1].id, card(&passed, id).checks[0].id);
    assert!(checks[0].from_project && checks[1].from_project && !checks[2].from_project);
    assert_eq!(
        checks.iter().map(|c| c.status).collect::<Vec<_>>(),
        [Skipped, Passed, Skipped]
    );
    let home = commit(&mut store, movement(id, InProgress, None, None));
    let pending = commit(&mut store, mark(&home, id, 2, Pending));
    rejected(
        &mut store,
        movement(id, Done, None, None),
        Error::PendingChecks,
    );
    commit(&mut store, mark(&pending, id, 2, Skipped));
    commit(&mut store, movement(id, Done, None, None));
}

#[test]
fn empty_snapshots_can_opt_in_once_and_project_checks_cannot_be_removed_or_renamed() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Agility");
    let id = add(&mut store, p, "Early");
    rejected(&mut store, ApplyDefinition { id }, Error::InvalidCheck);
    commit(&mut store, movement(id, InProgress, None, None));
    rejected(&mut store, ApplyDefinition { id }, Error::InvalidCheck);
    define(&mut store, p, &["Review"]);
    commit(&mut store, movement(id, Backlog, None, None));
    let again = commit(&mut store, movement(id, Testing, None, None));
    assert!(card(&again, id).checks.is_empty());
    let applied = commit(&mut store, ApplyDefinition { id });
    let check_id = card(&applied, id).checks[0].id.parse().unwrap();
    define(&mut store, p, &["Another"]);
    rejected(&mut store, ApplyDefinition { id }, Error::InvalidCheck);
    rejected(
        &mut store,
        RemoveCheck { id, check_id },
        Error::InvalidCheck,
    );
    rejected(
        &mut store,
        SaveCheck {
            id,
            check_id: Some(check_id),
            label: "New".into(),
        },
        Error::InvalidCheck,
    );
    let cleared = define(&mut store, p, &[]);
    assert!(cleared.projects[0].definition.is_empty());
    assert_eq!(card(&cleared, id).checks[0].label, "Review");
}

#[test]
fn custom_checks_have_stable_owners_and_edits_reset_the_result() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Agility");
    let id = add(&mut store, p, "One");
    let other = add(&mut store, p, "Two");
    let before = store.home().unwrap();
    for bad in [" ", "\n", "Bad\0label", "Two\rlines"] {
        rejected(&mut store, custom(id, bad), Error::InvalidCheck);
        assert_eq!(
            store
                .save_project(change(&before.version), definition(p, &[bad]))
                .unwrap_err(),
            Error::InvalidCheck
        );
    }
    assert_eq!(
        store
            .save_project(change(&before.version), definition(p, &["One", " One "]))
            .unwrap_err(),
        Error::DuplicateCheck
    );
    let request = change(&before.version);
    let first = store
        .task_action(request.clone(), custom(id, " Open "))
        .unwrap();
    let replay = store.task_action(request, custom(id, " Open ")).unwrap();
    assert_eq!(replay.projects, first.projects);
    assert_eq!(
        store
            .task_action(change(&before.version), custom(id, "Old"))
            .unwrap_err(),
        Error::StaleWorkspace
    );
    let check_id = card(&first, id).checks[0].id.parse().unwrap();
    rejected(&mut store, custom(id, "Open"), Error::DuplicateCheck);
    rejected(
        &mut store,
        SetCheck {
            id: other,
            check_id,
            status: Passed,
        },
        Error::InvalidCheck,
    );
    rejected(
        &mut store,
        RemoveCheck {
            id: other,
            check_id,
        },
        Error::InvalidCheck,
    );
    commit(&mut store, mark(&first, id, 0, Passed));
    let renamed = commit(
        &mut store,
        SaveCheck {
            id,
            check_id: Some(check_id),
            label: "Close".into(),
        },
    );
    assert_eq!(card(&renamed, id).checks[0].status, Pending);
    commit(&mut store, custom(id, "Next"));
    commit(
        &mut store,
        Archive {
            proceed_limit: false,
            id,
            archived: true,
        },
    );
    rejected(&mut store, RemoveCheck { id, check_id }, Error::InvalidTask);
    let open = commit(
        &mut store,
        Archive {
            proceed_limit: false,
            id,
            archived: false,
        },
    );
    let archived = store
        .set_project_archived(change(&open.version), p, true)
        .unwrap();
    rejected(&mut store, mark(&open, id, 0, Passed), Error::InvalidTask);
    store
        .set_project_archived(change(&archived.version), p, false)
        .unwrap();
    commit(&mut store, RemoveCheck { id, check_id });
    let added = commit(&mut store, custom(id, "Last"));
    assert_eq!(card(&added, id).checks[0].label, "Next");
    assert_eq!(card(&added, id).checks[1].label, "Last");
}

#[test]
fn inconsistent_backups_are_rejected_before_preview() {
    let root = tempdir().unwrap();
    let mut store = Store::open(&root.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    define(&mut store, p, &["Test"]);
    let id = add(&mut store, p, "One");
    let before = commit(&mut store, finish_skipping(id));
    for (i, sql) in [
        "UPDATE project_checks SET position = 2",
        "UPDATE project_checks SET label = 'bad' || char(0)",
        "UPDATE task_checks SET label = ' trailing '",
        "UPDATE task_checks SET id = 'oops'",
        "UPDATE task_checks SET status = 'pending'",
        "UPDATE task_checks SET position = 1",
        "UPDATE tasks SET checks_started = 0",
        "DROP TABLE task_checks",
    ]
    .into_iter()
    .enumerate()
    {
        let path = root.path().join(format!("broken-{i}.agility"));
        store.create_backup(&path).unwrap();
        Connection::open(&path).unwrap().execute_batch(sql).unwrap();
        assert_eq!(
            store.preview_restore(&path).unwrap_err(),
            Error::InvalidBackup,
            "{sql}"
        );
    }
    assert_eq!(store.home().unwrap().projects, before.projects);
    assert!(store.list_recovery().unwrap().is_empty());
}
