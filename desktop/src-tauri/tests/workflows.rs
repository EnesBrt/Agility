mod common;

use agility::{
    domain::{
        Assessment, BoardColumn, Error, Finish, GoalOutcome, Home, NoteChange, Review, Selection,
        SprintAction, Stage, TaskAction, default_columns,
    },
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn extra(id: Uuid, stage: Stage, name: &str, limit: Option<u32>) -> BoardColumn {
    BoardColumn {
        id: id.to_string(),
        stage,
        name: name.to_string(),
        limit,
    }
}
fn configure(project_id: Uuid, columns: Vec<BoardColumn>) -> TaskAction {
    TaskAction::ConfigureBoard {
        project_id,
        columns,
        proceed_limit: false,
    }
}
fn place(id: Uuid, stage: Stage, column_id: Uuid, before: Option<Uuid>) -> TaskAction {
    TaskAction::Move {
        id,
        stage,
        column_id: Some(column_id),
        before,
        proceed_limit: false,
        confirm_focus: None,
        proceed_blocked: false,
        skip_pending: false,
    }
}
fn accept(mut action: TaskAction) -> TaskAction {
    match &mut action {
        TaskAction::ConfigureBoard { proceed_limit, .. }
        | TaskAction::Move { proceed_limit, .. }
        | TaskAction::Archive { proceed_limit, .. }
        | TaskAction::Add { proceed_limit, .. } => *proceed_limit = true,
        _ => unreachable!(),
    }
    action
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
fn order(home: &Home, stage: Stage, key: Option<Uuid>) -> Vec<String> {
    home.projects[0]
        .tasks
        .iter()
        .filter(|t| !t.archived && t.stage == stage && t.column_id == key)
        .map(|t| t.title.clone())
        .collect()
}

#[test]
fn moving_within_a_stage_preserves_focus_and_merging_columns_preserves_card_order() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    let mut store = Store::open(&root).unwrap();
    let p = project(&mut store, "Desktop");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let c = add(&mut store, p, "Three");
    let d = add(&mut store, p, "Four");
    let x = Uuid::new_v4();
    let y = Uuid::new_v4();
    let mut draft = default_columns();
    draft[0].name = "Intake".into();
    draft.insert(2, extra(x, Stage::Backlog, "Triage", Some(2)));
    draft.push(extra(y, Stage::Backlog, "Parked", None));
    draft.swap(1, 2);
    commit(&mut store, configure(p, draft.clone()));
    let moved = commit(&mut store, place(d, Stage::Backlog, x, None));
    assert_eq!(order(&moved, Stage::Backlog, Some(x)), ["Four"]);
    commit(&mut store, place(a, Stage::Backlog, x, Some(d)));
    commit(&mut store, place(b, Stage::Backlog, y, None));
    rejects(
        &mut store,
        place(c, Stage::Backlog, x, Some(b)),
        Error::InvalidMove,
    );
    rejects(
        &mut store,
        place(c, Stage::Ready, x, None),
        Error::InvalidMove,
    );
    draft[1].name = "Decide".into();
    draft.swap(1, 6);
    let updated = commit(&mut store, configure(p, draft.clone()));
    assert_eq!(updated.projects[0].columns, draft);
    assert_eq!(order(&updated, Stage::Backlog, None), ["Three"]);
    assert_eq!(order(&updated, Stage::Backlog, Some(x)), ["One", "Four"]);
    drop(store);
    let mut store = Store::open(&root).unwrap();
    assert_eq!(store.home().unwrap().projects, updated.projects);
    let backup = tmp.path().join("board.agility");
    store.create_backup(&backup).unwrap();
    let reset = commit(&mut store, configure(p, default_columns()));
    assert_eq!(
        order(&reset, Stage::Backlog, None),
        ["Three", "Two", "One", "Four"]
    );
    let token = store.preview_restore(&backup).unwrap().token;
    let restored = store.apply_restore(token).unwrap();
    assert_eq!(restored.projects, updated.projects);
    let history = store.list_recovery().unwrap();
    let token = store.preview_recovery(history[0].id).unwrap().token;
    assert_eq!(store.apply_restore(token).unwrap().projects, reset.projects);
    let mut cols = default_columns();
    cols.push(extra(x, Stage::InProgress, "Pair review", None));
    commit(&mut store, configure(p, cols));
    let focused = commit(&mut store, movement(a, Stage::InProgress, None, None));
    let shifted = commit(&mut store, place(a, Stage::InProgress, x, None));
    assert_eq!(shifted.focus_id, focused.focus_id);
    assert_eq!(order(&shifted, Stage::InProgress, Some(x)), ["One"]);
    assert_eq!(shifted.resume_id, focused.resume_id);
    finish(
        &mut store,
        a,
        Finish::Save {
            note: NoteChange::Keep,
            pause: true,
        },
    );
    let parked = commit(&mut store, movement(a, Stage::InProgress, None, None));
    assert_eq!(parked.focus_id, None);
    assert_eq!(order(&parked, Stage::InProgress, None), ["One"]);
}

#[test]
fn limits_apply_to_create_restore_move_merge_and_tighter_settings_but_allow_reordering() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Desktop");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let c = add(&mut store, p, "Three");
    let x = Uuid::new_v4();
    let mut layout = default_columns();
    layout[0].limit = Some(1);
    layout.push(extra(x, Stage::Backlog, "Someday", Some(1)));
    rejects(&mut store, configure(p, layout.clone()), Error::WipLimit);
    let saved = commit(&mut store, accept(configure(p, layout.clone())));
    assert_eq!(saved.projects[0].columns, layout);
    let create = TaskAction::Add {
        project_id: p,
        details: input("Four"),
        proceed_limit: false,
    };
    rejects(&mut store, create.clone(), Error::WipLimit);
    commit(&mut store, accept(create));
    let moved = commit(&mut store, movement(b, Stage::Backlog, Some(a), None));
    assert_eq!(
        order(&moved, Stage::Backlog, None),
        ["Two", "One", "Three", "Four"]
    );
    commit(&mut store, place(b, Stage::Backlog, x, None));
    rejects(
        &mut store,
        place(c, Stage::Backlog, x, None),
        Error::WipLimit,
    );
    commit(&mut store, accept(place(c, Stage::Backlog, x, None)));
    let reorder = commit(&mut store, place(c, Stage::Backlog, x, Some(b)));
    assert_eq!(order(&reorder, Stage::Backlog, Some(x)), ["Three", "Two"]);
    commit(
        &mut store,
        TaskAction::Archive {
            id: b,
            archived: true,
            proceed_limit: false,
        },
    );
    let bring_back = TaskAction::Archive {
        id: b,
        archived: false,
        proceed_limit: false,
    };
    rejects(&mut store, bring_back.clone(), Error::WipLimit);
    commit(&mut store, accept(bring_back));
    layout[0].name = "Incoming".into();
    commit(&mut store, configure(p, layout.clone()));
    layout.pop();
    rejects(&mut store, configure(p, layout.clone()), Error::WipLimit);
    let combined = commit(&mut store, accept(configure(p, layout)));
    assert_eq!(
        order(&combined, Stage::Backlog, None),
        ["One", "Four", "Two", "Three"]
    );
}

#[test]
fn completed_sprints_keep_the_final_column_name_even_after_a_reset_and_restore() {
    let root = tempdir().unwrap();
    let live = root.path().join("live");
    let mut store = Store::open(&live).unwrap();
    let p = project(&mut store, "Desktop");
    let a = add(&mut store, p, "Publish the build");
    let b = add(&mut store, p, "Run tests");
    let x = Uuid::new_v4();
    let mut layout = default_columns();
    layout[4].name = "Released".into();
    layout.push(extra(x, Stage::Done, "Shipped", None));
    let home = commit(&mut store, configure(p, layout));
    let running = store
        .sprint_action(
            change(&home.version),
            SprintAction::Save {
                project_id: p,
                id: None,
                goal: "Publish".into(),
                review: Review::Goal {},
                items: vec![
                    Selection {
                        task_id: a,
                        optional: false,
                    },
                    Selection {
                        task_id: b,
                        optional: true,
                    },
                ],
                start: true,
            },
        )
        .unwrap();
    commit(&mut store, movement(b, Stage::Done, None, None));
    let completed = commit(&mut store, place(a, Stage::Done, x, None));
    store
        .sprint_action(
            change(&completed.version),
            SprintAction::Review {
                project_id: p,
                id: running.projects[0].sprints[0].id.parse().unwrap(),
                assessment: Assessment {
                    outcome: Some(GoalOutcome::Met),
                    result: "Published".into(),
                    improvement: String::new(),
                },
                end: true,
            },
        )
        .unwrap();
    commit(&mut store, configure(p, default_columns()));
    let reset = commit(&mut store, movement(a, Stage::Testing, None, None));
    let items = &reset.projects[0].sprints[0].items;
    assert_eq!(items[0].stage_at_end, Some(Stage::Done));
    assert_eq!(items[0].column_at_end.as_deref(), Some("Shipped"));
    assert_eq!(items[1].column_at_end.as_deref(), Some("Released"));
    let backup = root.path().join("completed.agility");
    store.create_backup(&backup).unwrap();
    drop(store);
    let mut store = Store::open(&live).unwrap();
    assert_eq!(store.home().unwrap().projects, reset.projects);
    commit(&mut store, movement(a, Stage::Backlog, None, None));
    let token = store.preview_restore(&backup).unwrap().token;
    assert_eq!(store.apply_restore(token).unwrap().projects, reset.projects);
    let db = Connection::open(&backup).unwrap();
    db.execute("UPDATE sprint_items SET column_at_end='Backlog'", [])
        .unwrap();
    drop(db);
    assert_eq!(
        store.preview_restore(&backup).unwrap_err(),
        Error::InvalidBackup
    );
}

#[test]
fn configuration_rejects_ambiguous_layouts_and_foreign_placements_atomically() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Project A");
    let a = add(&mut store, p, "One");
    let other = project(&mut store, "Project B");
    let b = add(&mut store, other, "Two");
    let x = Uuid::new_v4();
    let mut base = default_columns();
    base.push(extra(x, Stage::Ready, "Next up", Some(2)));
    commit(&mut store, configure(p, base.clone()));
    commit(&mut store, place(a, Stage::Ready, x, None));
    rejects(
        &mut store,
        place(b, Stage::Ready, x, None),
        Error::InvalidMove,
    );
    rejects(
        &mut store,
        configure(Uuid::new_v4(), base.clone()),
        Error::InvalidProject,
    );
    for name in [
        "",
        "  ",
        "Next\nup",
        "Backlog",
        "dOnE",
        "Ready",
        " Only",
        "bad\0value",
    ] {
        let mut invalid = base.clone();
        invalid[5].name = name.into();
        rejects(&mut store, configure(p, invalid), Error::InvalidWorkflow);
    }
    for limit in [0, u32::MAX] {
        let mut invalid = base.clone();
        invalid[5].limit = Some(limit);
        rejects(&mut store, configure(p, invalid), Error::InvalidWorkflow);
    }
    let mut missing = base.clone();
    missing.remove(4);
    let mut duplicate = base.clone();
    duplicate.push(extra(x, Stage::Ready, "Duplicate ID", None));
    let mut changed = base.clone();
    changed[5].stage = Stage::Done;
    let mut invalid_id = base.clone();
    invalid_id[5].id = "next".into();
    for invalid in [missing, duplicate, changed, invalid_id] {
        rejects(&mut store, configure(p, invalid), Error::InvalidWorkflow);
    }
}

#[test]
fn restore_rejects_corrupt_placements_and_noncontiguous_column_positions() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Desktop");
    let id = add(&mut store, p, "One");
    let x = Uuid::new_v4();
    let mut layout = default_columns();
    layout.push(extra(x, Stage::Ready, "Next up", None));
    commit(&mut store, configure(p, layout));
    let original = commit(&mut store, place(id, Stage::Ready, x, None));
    for (i, statement) in [
        "UPDATE workflow_columns SET position=8 WHERE position=5",
        "UPDATE workflow_columns SET name='done' WHERE position=5",
        "UPDATE workflow_columns SET name='Ready' WHERE position=5",
        "UPDATE workflow_columns SET stage='done' WHERE position=5",
        "UPDATE task_columns SET column_id='ready'",
        "DELETE FROM workflow_columns WHERE id='backlog'",
    ]
    .iter()
    .enumerate()
    {
        let path = tmp.path().join(format!("malformed-{i}.agility"));
        store.create_backup(&path).unwrap();
        let db = Connection::open(&path).unwrap();
        assert_eq!(db.execute(statement, []).unwrap(), 1);
        drop(db);
        assert_eq!(
            store.preview_restore(&path).unwrap_err(),
            Error::InvalidBackup,
            "{statement}"
        );
        let after = store.home().unwrap();
        assert_eq!(after.version, original.version);
        assert_eq!(after.projects, original.projects);
    }
}

#[test]
fn a_limit_failure_rolls_back_focus_and_checks_and_an_approved_retry_only_moves_once() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(tmp.path()).unwrap();
    let p = project(&mut store, "Desktop");
    let first = add(&mut store, p, "Fix the picker");
    let second = add(&mut store, p, "Review the fix");
    let key = Uuid::new_v4();
    let mut columns = default_columns();
    columns.push(extra(key, Stage::InProgress, "Review", Some(1)));
    commit(&mut store, configure(p, columns));
    let started = commit(&mut store, place(first, Stage::InProgress, key, None));
    let mut action = place(second, Stage::InProgress, key, None);
    rejects(&mut store, accept(action.clone()), Error::FocusConflict);
    if let TaskAction::Move { confirm_focus, .. } = &mut action {
        *confirm_focus = Some(first);
    }
    rejects(&mut store, action.clone(), Error::WipLimit);
    let approved = accept(action);
    let op = change(&started.version);
    let after = store.task_action(op.clone(), approved.clone()).unwrap();
    let replayed = store.task_action(op, approved).unwrap();
    assert_eq!(after.version, replayed.version);
    assert_eq!(after.projects, replayed.projects);
    assert_eq!(after.focus_id, Some(second.to_string()));
    assert!(after.projects[0].tasks[0].paused_at.is_some());
    assert!(after.projects[0].tasks[1].checks_started);
    assert_eq!(
        order(&after, Stage::InProgress, Some(key)),
        ["Fix the picker", "Review the fix"]
    );
}
