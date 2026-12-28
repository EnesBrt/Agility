mod common;
use common::*;

use agility::{
    domain::{
        Details, Edit, Error, Fields, Finish, Home, Kind, NoteChange, Priority,
        Stage::{self, *},
        Task, TaskAction,
    },
    storage::Store,
};
use rusqlite::Connection;
use tempfile::{TempDir, tempdir};
use uuid::Uuid;

fn fields(next: &str) -> Fields {
    Fields {
        next_action: next.into(),
        ..Default::default()
    }
}

fn note(next: &str, pause: bool) -> Finish {
    Finish::Save {
        note: NoteChange::Replace {
            fields: fields(next),
        },
        pause,
    }
}

fn task(home: &Home, id: Uuid) -> &Task {
    let id = id.to_string();
    home.projects
        .iter()
        .chain(&home.archived_projects)
        .flat_map(|p| &p.tasks)
        .find(|task| task.id == id)
        .unwrap()
}

fn order(home: &Home, stage: Stage) -> Vec<Uuid> {
    home.projects[0]
        .tasks
        .iter()
        .filter(|t| !t.archived && t.stage == stage)
        .map(|task| task.id.parse().unwrap())
        .collect()
}

fn setup() -> (TempDir, Store) {
    let root = tempdir().unwrap();
    let store = Store::open(root.path()).unwrap();
    (root, store)
}

#[test]
fn capture_edit_reorder_archive_and_replay_keep_one_stable_card() {
    let (root, mut store) = setup();
    let p = project(&mut store, "Agility");
    let start = store.home().unwrap();
    for title in ["\t \u{2002}", "bad\nname", "a\0b"] {
        let action = TaskAction::Add {
            proceed_limit: false,
            project_id: p,
            details: input(title),
        };
        assert_eq!(
            store
                .task_action(change(&start.version), action)
                .unwrap_err(),
            Error::InvalidTask
        );
    }
    let req = change(&start.version);
    let action = TaskAction::Add {
        proceed_limit: false,
        project_id: p,
        details: input("   Search  "),
    };
    let one = store.task_action(req.clone(), action.clone()).unwrap();
    let replay = store.task_action(req.clone(), action.clone()).unwrap();
    assert_eq!(one.version, replay.version);
    assert_eq!(one.projects, replay.projects);
    let a = order(&one, Backlog)[0];
    let first = task(&one, a);
    assert_eq!(first.code, "AG-1");
    assert_eq!(first.title, "Search");
    assert_eq!((first.priority, first.kind), (Priority::Normal, Kind::Idea));
    let b = add(&mut store, p, "Export");
    assert_eq!(
        store.task_action(req, action).unwrap_err(),
        Error::StaleWorkspace
    );
    let before = commit(&mut store, movement(b, Backlog, Some(a), None));
    assert_eq!(order(&before, Backlog), [b, a]);
    let unchanged = commit(&mut store, movement(b, Backlog, Some(a), None));
    assert_eq!(before.version, unchanged.version);
    let details = Details {
        plan: Default::default(),
        labels: vec![],
        title: "Test search".into(),
        description: "Check café\n👋".into(),
        kind: Kind::Bug,
        priority: Priority::High,
    };
    let edited = commit(&mut store, TaskAction::Edit { id: a, details });
    assert_eq!(order(&edited, Backlog), [b, a]);
    let archived = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: b,
            archived: true,
        },
    );
    assert_eq!(archived.projects[0].open_count, 1);
    assert!(task(&archived, b).archived);
    let c = add(&mut store, p, "Another");
    let home = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: b,
            archived: false,
        },
    );
    assert_eq!(order(&home, Backlog), [a, c, b]);
    assert_eq!(task(&home, b).code, "AG-2");
    assert_eq!(task(&home, c).code, "AG-3");
    drop(store);
    let reopened = Store::open(root.path()).unwrap().home().unwrap();
    assert_eq!(reopened.projects, home.projects);
    assert_eq!(task(&reopened, a).description, "Check café\n👋");
    assert_eq!(task(&reopened, a).priority, Priority::High);
}

#[test]
fn pause_restart_resume_test_retry_finish_and_reopen_preserve_confirmed_context() {
    let (root, mut store) = setup();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Preserve order");
    let active = commit(&mut store, movement(a, InProgress, None, None));
    assert_eq!(active.focus_id, Some(a.to_string()));
    let content = Fields {
        last_result: "Dragging works.".into(),
        next_action: "Try keyboard movement.".into(),
        reference: "Z:\\missing.rs".into(),
    };
    let save = Finish::Save {
        note: NoteChange::Replace {
            fields: content.clone(),
        },
        pause: true,
    };
    let paused = finish(&mut store, a, save.clone());
    assert_eq!(paused.focus_id, None);
    assert_eq!(paused.resume_id, Some(a.to_string()));
    assert_eq!(
        task(&paused, a).paused_at,
        Some(task(&paused, a).note.as_ref().unwrap().at)
    );
    assert_eq!(task(&paused, a).note.as_ref().unwrap().fields, content);
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let reopened = store.home().unwrap();
    assert_eq!(reopened.projects, paused.projects);
    assert_eq!(reopened.resume_id, paused.resume_id);
    let resume = TaskAction::Resume {
        proceed_blocked: false,
        id: a,
        confirm_focus: None,
    };
    let resumed = commit(&mut store, resume.clone());
    assert!(task(&resumed, a).paused_at.is_none());
    let again = finish(&mut store, a, save);
    assert_eq!(task(&again, a).note, task(&paused, a).note);
    commit(&mut store, resume.clone());
    let kept = finish(
        &mut store,
        a,
        Finish::Save {
            note: NoteChange::Keep,
            pause: true,
        },
    );
    assert_eq!(task(&kept, a).note, task(&paused, a).note);
    commit(&mut store, resume.clone());
    let testing = commit(&mut store, movement(a, Testing, None, None));
    let retry = commit(&mut store, movement(a, InProgress, None, None));
    assert_eq!(
        task(&retry, a).last_active_at,
        task(&testing, a).last_active_at
    );
    assert_eq!(task(&retry, a).note, task(&paused, a).note);
    let done = commit(&mut store, movement(a, Done, None, None));
    assert_eq!(done.projects[0].open_count, 0);
    assert_eq!((done.focus_id, done.resume_id), (None, None));
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let home = store.home().unwrap();
    assert_eq!(order(&home, Done), [a]);
    assert_eq!(home.resume_id, None);
    assert_eq!(
        store
            .task_action(change(&home.version), resume)
            .unwrap_err(),
        Error::InvalidMove
    );
    let reopened = commit(&mut store, movement(a, InProgress, None, None));
    assert_eq!(reopened.projects[0].open_count, 1);
    assert_eq!(task(&reopened, a).note, task(&paused, a).note);
    let cleared = finish(
        &mut store,
        a,
        Finish::Save {
            note: NoteChange::Clear,
            pause: false,
        },
    );
    assert!(task(&cleared, a).note.is_none());
    assert_eq!(cleared.focus_id, Some(a.to_string()));
}

#[test]
fn switching_is_confirmed_atomic_and_independent_of_recents_or_note_saves() {
    let (root, mut store) = setup();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Search");
    let q = project(&mut store, "Bookmarks");
    let b = add(&mut store, q, "Search");
    commit(&mut store, movement(a, Testing, None, None));
    let old = finish(&mut store, a, note("Agility first", false));
    let rejected = store
        .task_action(change(&old.version), movement(b, InProgress, None, None))
        .unwrap_err();
    assert_eq!(rejected, Error::FocusConflict);
    let rejected = store
        .task_action(change(&old.version), movement(b, InProgress, None, Some(b)))
        .unwrap_err();
    assert_eq!(rejected, Error::StaleWorkspace);
    let unchanged = store.home().unwrap();
    assert_eq!(unchanged.projects, old.projects);
    assert_eq!(unchanged.version, old.version);
    assert_eq!(unchanged.focus_id, old.focus_id);
    let switched = commit(&mut store, movement(b, InProgress, None, Some(a)));
    assert_eq!(switched.focus_id, Some(b.to_string()));
    assert_eq!(task(&switched, a).note, task(&old, a).note);
    assert_eq!(task(&switched, a).stage, Testing);
    assert!(task(&switched, a).paused_at.is_some());
    assert!(task(&switched, b).note.is_none());
    let edit = finish(&mut store, a, note("Edited Agility", false));
    let visited = store.open_project(change(&edit.version), p).unwrap();
    assert_eq!(visited.projects[0].resume_id, Some(a.to_string()));
    assert_eq!(visited.projects[1].resume_id, Some(b.to_string()));
    assert_eq!(visited.resume_id, Some(b.to_string()));
    let retried = commit(&mut store, movement(a, InProgress, None, None));
    assert_eq!(retried.resume_id, Some(b.to_string()));
    assert_eq!(retried.focus_id, Some(b.to_string()));
    assert_eq!(
        store
            .task_action(
                change(&retried.version),
                TaskAction::Resume {
                    proceed_blocked: false,
                    id: a,
                    confirm_focus: None
                }
            )
            .unwrap_err(),
        Error::FocusConflict
    );
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let home = store.home().unwrap();
    assert_eq!(home.focus_id, None);
    assert_eq!(home.resume_id, Some(b.to_string()));
    assert!(task(&home, b).paused_at.is_none());
    let first = commit(
        &mut store,
        TaskAction::Resume {
            proceed_blocked: false,
            id: a,
            confirm_focus: None,
        },
    );
    let archived = store
        .set_project_archived(change(&first.version), p, true)
        .unwrap();
    assert_eq!(archived.focus_id, None);
    assert_eq!(archived.resume_id, Some(b.to_string()));
    assert_eq!(archived.projects.len(), 1);
    assert_eq!(archived.archived_projects[0].tasks, first.projects[0].tasks);
    assert!(
        store
            .task_action(change(&archived.version), movement(a, Done, None, None))
            .is_err()
    );
    let second = commit(
        &mut store,
        TaskAction::Resume {
            proceed_blocked: false,
            id: b,
            confirm_focus: None,
        },
    );
    let restored = store
        .set_project_archived(change(&second.version), p, false)
        .unwrap();
    assert_eq!(restored.resume_id, Some(b.to_string()));
    assert_eq!(restored.focus_id, Some(b.to_string()));
    let fallback = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: b,
            archived: true,
        },
    );
    assert_eq!(fallback.resume_id, Some(a.to_string()));
    assert_eq!(fallback.focus_id, None);
    assert_eq!(task(&fallback, a).note, task(&edit, a).note);
    let ready = commit(&mut store, movement(a, Ready, None, None));
    assert_eq!(ready.resume_id, None);
}

#[test]
fn a_recovered_draft_is_separate_and_only_the_current_editor_can_confirm_or_discard_it() {
    let (root, mut store) = setup();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Search");
    commit(&mut store, movement(a, InProgress, None, None));
    let confirmed = finish(&mut store, a, note("Saved", false));
    let replaced = editor(&mut store, a);
    let mut edit = editor(&mut store, a);
    assert_eq!(
        store
            .save_draft(change(&confirmed.version), replaced, fields("Old tab"))
            .unwrap_err(),
        Error::ExpiredEditor
    );
    let req = change(&confirmed.version);
    let version = store
        .save_draft(req.clone(), edit, fields("Early draft"))
        .unwrap();
    assert_eq!(
        store.save_draft(req, edit, fields("Early draft")).unwrap(),
        version
    );
    assert_eq!(
        store
            .save_draft(change(&version), edit, fields("Late"))
            .unwrap_err(),
        Error::ExpiredEditor
    );
    edit.sequence += 1;
    let back = store
        .save_draft(change(&version), edit, fields("Saved"))
        .unwrap();
    assert!(task(&store.home().unwrap(), a).draft.is_none());
    edit.sequence += 1;
    let blank = store
        .save_draft(change(&back), edit, Fields::default())
        .unwrap();
    assert!(task(&store.home().unwrap(), a).draft.is_some());
    edit.sequence += 1;
    store
        .save_draft(change(&blank), edit, fields("Recover me"))
        .unwrap();
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let recovered = store.home().unwrap();
    assert_eq!(recovered.focus_id, None);
    assert_eq!(recovered.resume_id, Some(a.to_string()));
    assert_eq!(task(&recovered, a).note, task(&confirmed, a).note);
    assert_eq!(
        task(&recovered, a).draft.as_ref().unwrap().fields,
        fields("Recover me")
    );
    edit.sequence += 1;
    assert_eq!(
        store
            .save_draft(change(&recovered.version), edit, fields("Late"))
            .unwrap_err(),
        Error::ExpiredEditor
    );
    let current = editor(&mut store, a);
    let saved = store
        .finish_note(
            change(&recovered.version),
            current,
            note("Recover me", false),
        )
        .unwrap();
    assert!(task(&saved, a).draft.is_none());
    assert_eq!(
        task(&saved, a).note.as_ref().unwrap().fields,
        fields("Recover me")
    );
    assert_eq!(
        store
            .save_draft(
                change(&saved.version),
                Edit {
                    sequence: 2,
                    ..current
                },
                fields("Delayed")
            )
            .unwrap_err(),
        Error::ExpiredEditor
    );
    let mut current = editor(&mut store, a);
    let version = store
        .save_draft(change(&saved.version), current, fields("Throw away"))
        .unwrap();
    current.sequence += 1;
    assert_eq!(
        store
            .finish_note(change(&version), current, note("   ", false))
            .unwrap_err(),
        Error::InvalidNote
    );
    let discarded = store
        .finish_note(change(&version), current, Finish::Discard)
        .unwrap();
    assert_eq!(task(&discarded, a).note, task(&saved, a).note);
    assert!(task(&discarded, a).draft.is_none());
}

#[test]
fn archived_work_and_context_transfer_only_after_resolving_drafts_and_restore_ends_focus() {
    let (root, mut store) = setup();
    let tmp = tempdir().unwrap();
    let file = tmp.path().join("from.agility");
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Search");
    let b = add(&mut store, p, "Another");
    commit(&mut store, movement(a, InProgress, None, None));
    let old = finish(&mut store, a, note("First", false));
    let edit = editor(&mut store, a);
    let version = store
        .save_draft(change(&old.version), edit, fields("Half done"))
        .unwrap();
    let leave = change(&version);
    let left = store
        .finish_note(
            leave.clone(),
            Edit {
                sequence: 2,
                ..edit
            },
            Finish::Leave,
        )
        .unwrap();
    assert!(task(&left, a).draft.is_some());
    let replay = store
        .finish_note(
            leave,
            Edit {
                sequence: 2,
                ..edit
            },
            Finish::Leave,
        )
        .unwrap();
    assert_eq!(replay.version, version);
    assert_eq!(replay.projects, left.projects);
    let switched = commit(&mut store, movement(b, Testing, None, Some(a)));
    assert_eq!(task(&switched, a).draft, task(&left, a).draft);
    let archived = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: a,
            archived: true,
        },
    );
    let hidden = store
        .set_project_archived(change(&archived.version), p, true)
        .unwrap();
    assert!(hidden.projects.is_empty());
    assert_eq!(store.create_backup(&file).unwrap_err(), Error::PendingDraft);
    assert_eq!(
        store.preview_restore(&file).unwrap_err(),
        Error::PendingDraft
    );
    let resolved = finish(&mut store, a, note("Saved from Settings", false));
    assert!(task(&resolved, a).draft.is_none());
    store.create_backup(&file).unwrap();
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let active = store
        .set_project_archived(change(&store.home().unwrap().version), p, false)
        .unwrap();
    let picked = store
        .task_action(
            change(&active.version),
            TaskAction::Resume {
                proceed_blocked: false,
                id: b,
                confirm_focus: None,
            },
        )
        .unwrap();
    let preview = store.preview_restore(&file).unwrap();
    assert_eq!(
        (
            preview.archived_projects,
            preview.archived_tasks,
            preview.tasks
        ),
        (1, 1, 2)
    );
    let restored = store.apply_restore(preview.token).unwrap();
    assert_eq!(restored.archived_projects, resolved.archived_projects);
    assert_eq!(restored.focus_id, None);
    assert_ne!(restored.version.session, picked.version.session);
    let id = store.list_recovery().unwrap()[0].id;
    let recovery = store.preview_recovery(id).unwrap();
    let recovered = store.apply_restore(recovery.token).unwrap();
    assert_eq!(recovered.projects, picked.projects);
    assert_eq!(recovered.focus_id, None);
    assert_eq!(recovered.resume_id, Some(b.to_string()));
    let restored = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: a,
            archived: false,
        },
    );
    assert_eq!(task(&restored, a).stage, Backlog);
    assert_eq!(
        task(&restored, a).note.as_ref().unwrap().fields,
        fields("Saved from Settings")
    );
}

#[test]
fn invalid_anchors_and_a_mid_move_failure_roll_back_focus_order_and_revision_together() {
    let (root, mut store) = setup();
    let q = project(&mut store, "Other");
    let other = add(&mut store, q, "Other");
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Active");
    let b = add(&mut store, p, "Drag");
    let c = add(&mut store, p, "Ready");
    let d = add(&mut store, p, "Hidden");
    commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: d,
            archived: true,
        },
    );
    commit(&mut store, movement(c, Ready, None, None));
    let old = commit(&mut store, movement(a, InProgress, None, None));
    for anchor in [a, b, d, other, Uuid::new_v4()] {
        let action = movement(b, Ready, Some(anchor), None);
        assert_eq!(
            store.task_action(change(&old.version), action).unwrap_err(),
            Error::InvalidMove
        );
    }
    let db = Connection::open(root.path().join("workspace.sqlite3")).unwrap();
    db.execute_batch(
        "CREATE TRIGGER fail_move BEFORE UPDATE OF position ON tasks
      WHEN OLD.position >= 2 BEGIN SELECT RAISE(ABORT,'simulated interrupted move'); END;",
    )
    .unwrap();
    let req = change(&old.version);
    let action = movement(b, InProgress, Some(a), Some(a));
    assert_eq!(
        store.task_action(req.clone(), action.clone()).unwrap_err(),
        Error::Storage
    );
    let after = store.home().unwrap();
    assert_eq!(after.version, old.version);
    assert_eq!(after.projects, old.projects);
    assert_eq!(after.focus_id, old.focus_id);
    db.execute_batch("DROP TRIGGER fail_move").unwrap();
    let retry = store.task_action(req.clone(), action.clone()).unwrap();
    assert_eq!(order(&retry, InProgress), [b, a]);
    assert_eq!(retry.focus_id, Some(b.to_string()));
    assert_eq!(
        store.task_action(req, action).unwrap().projects,
        retry.projects
    );
    drop(store);
    assert_eq!(
        Store::open(root.path()).unwrap().home().unwrap().projects,
        retry.projects
    );
}

#[test]
fn mixed_moves_match_an_independent_list_across_restarts() {
    let (root, mut store) = setup();
    let p = project(&mut store, "Agility");
    let stages = [Backlog, Ready, InProgress, Testing, Done];
    let mut lists = stages.map(|_| Vec::new());
    for i in 1..=12 {
        lists[0].push(add(&mut store, p, &format!("Task {i}")));
    }
    let mut state = 257u32;
    let mut pick = |size: usize| {
        state = state.wrapping_mul(1664525).wrapping_add(1013904223);
        (state as usize >> 8) % size
    };
    for round in 0..240 {
        let mut source = pick(5);
        while lists[source].is_empty() {
            source = (source + 1) % 5;
        }
        let pos = pick(lists[source].len());
        let id = lists[source].remove(pos);
        let dest = if round % 3 == 0 { source } else { pick(5) };
        let at = pick(lists[dest].len() + 1);
        let anchor = lists[dest].get(at).copied();
        lists[dest].insert(at, id);
        let current = store.home().unwrap();
        let confirmed = if stages[dest].eligible() && !stages[source].eligible() {
            current.focus_id.map(|v| v.parse().unwrap())
        } else {
            None
        };
        let result = store
            .task_action(
                change(&current.version),
                movement(id, stages[dest], anchor, confirmed),
            )
            .unwrap();
        for (i, stage) in stages.iter().enumerate() {
            assert_eq!(order(&result, *stage), lists[i], "after move {round}");
        }
        assert_eq!(result.projects[0].open_count, 12 - lists[4].len());
        if round % 40 == 39 {
            drop(store);
            store = Store::open(root.path()).unwrap();
            let reopened = store.home().unwrap();
            assert_eq!(reopened.projects, result.projects);
            assert_eq!(reopened.resume_id, result.resume_id);
            assert_eq!(reopened.focus_id, None);
        }
    }
}

#[test]
fn a_backup_must_have_valid_text_dates_positions_and_available_counters() {
    let (root, mut store) = setup();
    let project = project(&mut store, "Agility");
    let id = add(&mut store, project, "Test");
    commit(&mut store, movement(id, InProgress, None, None));
    let home = finish(&mut store, id, note("Confirmed", true));
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("sample.agility");
    store.create_backup(&path).unwrap();
    let bytes = std::fs::read(&path).unwrap();
    for sql in [
        "UPDATE projects SET created_at_ms = -2",
        "UPDATE projects SET goal = CAST(x'FF' AS TEXT)",
        "UPDATE projects SET next_task_no = 9223372036854775807",
        "UPDATE projects SET next_task_no = 1",
        "UPDATE projects SET last_open_rev = 999",
        "UPDATE projects SET archived_at_ms = 253402300800000",
        "UPDATE tasks SET created_at_ms = -1",
        "UPDATE tasks SET last_focus_at_ms = 9223372036854775807",
        "UPDATE tasks SET paused_at_ms = 0",
        "UPDATE tasks SET last_focus_rev = 999",
        "UPDATE tasks SET description = 'text' || char(0)",
        "UPDATE tasks SET position = 4",
        "UPDATE resume_notes SET saved_at_ms = 253402300800000",
        "UPDATE resume_notes SET reference = 'a' || char(0) || 'b'",
        "UPDATE resume_notes SET next_action = char(9)",
        "UPDATE workspace_meta SET revision = 9223372036854775807",
    ] {
        std::fs::write(&path, &bytes).unwrap();
        let db = Connection::open(&path).unwrap();
        db.execute_batch(sql).unwrap();
        drop(db);
        assert_eq!(
            store.preview_restore(&path).unwrap_err(),
            Error::InvalidBackup,
            "{sql}"
        );
        assert_eq!(store.home().unwrap().version, home.version);
    }
    drop(store);
    assert_eq!(
        Store::open(root.path()).unwrap().home().unwrap().projects,
        home.projects
    );
}

#[test]
fn changing_priorities_across_projects_preserves_context_and_counts_after_relaunch() {
    let (root, mut store) = setup();
    let work = project(&mut store, "Agility");
    let a = add(&mut store, work, "Start here");
    let b = add(&mut store, work, "Check it");
    let reading = project(&mut store, "Bookmarks");
    let c = add(&mut store, reading, "Read");
    let d = add(&mut store, reading, "Share");
    commit(&mut store, movement(a, InProgress, None, None));
    finish(&mut store, a, note("Work note", false));
    commit(&mut store, movement(c, Testing, None, Some(a)));
    finish(&mut store, c, note("First revision", false));
    let revised = finish(&mut store, c, note("Check the import", false));
    let paused = finish(
        &mut store,
        c,
        Finish::Save {
            note: NoteChange::Keep,
            pause: true,
        },
    );
    assert_eq!(task(&revised, c).note, task(&paused, c).note);

    // A priority edit and a rename must not reset manual ordering or recency.
    commit(&mut store, movement(c, Backlog, Some(d), None));
    let mut details = input("Share");
    details.priority = Priority::High;
    let edited = commit(&mut store, TaskAction::Edit { id: d, details });
    assert_eq!(order(&edited, Backlog), [c, d]);
    let renamed = store
        .save_project(
            change(&edited.version),
            agility::domain::ProjectInput {
                id: Some(work),
                name: "Agility desktop".into(),
                goal: "Offline first".into(),
                definition: None,
            },
        )
        .unwrap();
    assert_eq!(renamed.resume_id, Some(a.to_string()));
    let set_aside = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: c,
            archived: true,
        },
    );
    assert_eq!(set_aside.projects[0].open_count, 1);
    let again = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: c,
            archived: false,
        },
    );
    assert_eq!(order(&again, Backlog), [d, c]);
    let archived = store
        .set_project_archived(change(&again.version), reading, true)
        .unwrap();
    let restored = store
        .set_project_archived(change(&archived.version), reading, false)
        .unwrap();
    let recent = store.open_project(change(&restored.version), work).unwrap();
    drop(store);

    let home = Store::open(root.path()).unwrap().home().unwrap();
    assert_eq!(home.projects, recent.projects);
    assert_eq!(home.projects.len(), 2);
    assert!(home.archived_projects.is_empty());
    assert!(home.projects.iter().all(|p| p.open_count == 2));
    assert_eq!(home.projects[0].name, "Agility desktop");
    assert_eq!(home.projects[0].goal, "Offline first");
    assert_eq!(home.projects[1].name, "Bookmarks");
    assert_eq!(home.resume_id, Some(a.to_string()));
    assert_eq!(
        task(&home, a).note.as_ref().unwrap().fields,
        fields("Work note")
    );
    assert_eq!(task(&home, c).note, task(&revised, c).note);
    assert!(task(&home, b).note.is_none() && task(&home, d).note.is_none());
}
