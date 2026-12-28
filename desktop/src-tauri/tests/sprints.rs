mod common;

use agility::{
    domain::{
        Error, Finish, Home, NoteChange, Review, Selection, SprintAction, Stage::*, TaskAction,
    },
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn plan(project_id: Uuid, id: Option<Uuid>, start: bool, items: &[(Uuid, bool)]) -> SprintAction {
    SprintAction::Save {
        project_id,
        id,
        start,
        goal: "  Make offline search usable  ".into(),
        review: Review::Sessions { count: 5 },
        items: items
            .iter()
            .map(|&(task_id, optional)| Selection { task_id, optional })
            .collect(),
    }
}

fn sprint(store: &mut Store, action: SprintAction) -> Home {
    store
        .sprint_action(change(&store.home().unwrap().version), action)
        .unwrap()
}

fn reject(store: &mut Store, action: SprintAction, error: Error) {
    let before = store.home().unwrap();
    assert_eq!(
        store
            .sprint_action(change(&before.version), action)
            .unwrap_err(),
        error
    );
    let after = store.home().unwrap();
    assert_eq!(before.version, after.version);
    assert_eq!(before.projects, after.projects);
    assert_eq!(before.archived_projects, after.archived_projects);
    assert_eq!(before.focus_id, after.focus_id);
}

fn current(home: &Home) -> Uuid {
    home.projects[0].sprints[0].id.parse().unwrap()
}

#[test]
fn a_draft_survives_restart_and_starting_does_not_move_or_focus_any_card() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Search");
    let a = add(&mut store, p, "Filter by title");
    let b = add(&mut store, p, "Keyboard shortcut");
    let before = commit(&mut store, movement(a, InProgress, None, None));
    let request = change(&before.version);
    let draft = plan(p, None, false, &[(a, false), (b, true)]);
    let home = store.sprint_action(request.clone(), draft.clone()).unwrap();
    let again = store.sprint_action(request, draft.clone()).unwrap();
    assert_eq!(home.version, again.version);
    assert_eq!(home.projects, again.projects);
    assert_eq!(home.projects[0].tasks, before.projects[0].tasks);
    assert_eq!(home.focus_id, before.focus_id);
    let id = current(&home);
    let saved = &home.projects[0].sprints[0];
    assert!(saved.started_at.is_none() && saved.ended_at.is_none());
    assert_eq!(saved.number, 1);
    assert_eq!(saved.goal, "Make offline search usable");
    assert_eq!(saved.items.len(), 2);
    assert!(saved.items[1].optional);
    reject(&mut store, draft, Error::SprintChanged);
    reject(
        &mut store,
        SprintAction::End { project_id: p, id },
        Error::SprintChanged,
    );
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    assert_eq!(store.home().unwrap().projects, home.projects);
    let start = sprint(
        &mut store,
        plan(p, Some(id), true, &[(a, false), (b, true)]),
    );
    assert_eq!(current(&start), id);
    assert!(start.projects[0].sprints[0].started_at.is_some());
    assert_eq!(start.projects[0].tasks, before.projects[0].tasks);
    assert_eq!(start.resume_id, Some(a.to_string()));
    assert_eq!(start.focus_id, None);
    let changed = sprint(&mut store, plan(p, Some(id), true, &[(a, false)]));
    assert_eq!(changed.projects[0].sprints[0].items.len(), 1);
    assert_eq!(
        changed.projects[0].sprints[0].started_at,
        start.projects[0].sprints[0].started_at
    );
    assert_eq!(changed.projects[0].tasks, before.projects[0].tasks);
    reject(
        &mut store,
        plan(p, Some(id), false, &[]),
        Error::SprintChanged,
    );
    reject(
        &mut store,
        SprintAction::Discard { project_id: p, id },
        Error::SprintChanged,
    );
}

#[test]
fn closing_and_carrying_forward_preserve_history_and_live_task_state_independently() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Search");
    let a = add(&mut store, p, "Search");
    let b = add(&mut store, p, "Shortcut");
    commit(
        &mut store,
        TaskAction::SaveCheck {
            id: b,
            check_id: None,
            label: "Verify keys".into(),
        },
    );
    let home = sprint(&mut store, plan(p, None, true, &[(a, false), (b, true)]));
    let id = current(&home);
    commit(&mut store, movement(a, Done, None, None));
    commit(&mut store, movement(b, Testing, None, None));
    let working = finish(
        &mut store,
        b,
        Finish::Save {
            note: NoteChange::Replace {
                fields: agility::domain::Fields {
                    next_action: "Try tab order".into(),
                    ..Default::default()
                },
            },
            pause: false,
        },
    );
    assert!(working.projects[0].sprints[0].ended_at.is_none());
    reject(
        &mut store,
        plan(p, Some(id), true, &[(b, false)]),
        Error::InvalidScope,
    );
    reject(
        &mut store,
        plan(p, Some(id), true, &[(a, true), (b, false)]),
        Error::InvalidScope,
    );
    let end = SprintAction::End { project_id: p, id };
    let request = change(&working.version);
    let ended = store.sprint_action(request.clone(), end.clone()).unwrap();
    let replay = store.sprint_action(request, end.clone()).unwrap();
    assert_eq!(ended.projects, replay.projects);
    assert_eq!(ended.focus_id, working.focus_id);
    assert_eq!(ended.resume_id, working.resume_id);
    assert_eq!(ended.projects[0].tasks, working.projects[0].tasks);
    let snapshot = &ended.projects[0].sprints[0];
    assert!(snapshot.ended_at.is_some());
    assert_eq!(snapshot.items[0].stage_at_end, Some(Done));
    assert_eq!(snapshot.items[1].stage_at_end, Some(Testing));
    assert_eq!(snapshot.items[1].title_at_end.as_deref(), Some("Shortcut"));
    reject(&mut store, end, Error::SprintChanged);
    reject(
        &mut store,
        plan(p, Some(id), true, &[(b, false)]),
        Error::SprintChanged,
    );
    reject(
        &mut store,
        plan(p, None, true, &[(a, false)]),
        Error::InvalidScope,
    );
    let next = sprint(&mut store, plan(p, None, true, &[(b, false)]));
    assert_eq!(next.projects[0].sprints[0].number, 2);
    assert_eq!(next.projects[0].tasks, working.projects[0].tasks);
    commit(
        &mut store,
        TaskAction::Edit {
            id: b,
            details: input("Rename the shortcut"),
        },
    );
    commit(&mut store, movement(a, Ready, None, None));
    let archived = commit(
        &mut store,
        TaskAction::Archive {
            id: b,
            archived: true,
        },
    );
    assert!(archived.projects[0].sprints[0].items.is_empty());
    assert_eq!(&archived.projects[0].sprints[1], snapshot);
    drop(store);
    assert_eq!(
        Store::open(root.path()).unwrap().home().unwrap().projects,
        archived.projects
    );
}

#[test]
fn scope_is_project_local_and_duplicate_archived_or_stale_selections_fail_atomically() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "One");
    let a = add(&mut store, p, "First");
    let second = project(&mut store, "Two");
    let b = add(&mut store, second, "Other");
    let c = add(&mut store, p, "Archived");
    commit(
        &mut store,
        TaskAction::Archive {
            id: c,
            archived: true,
        },
    );
    for bad in [b, c, Uuid::new_v4(), a] {
        reject(
            &mut store,
            plan(p, None, true, &[(a, false), (bad, true)]),
            Error::InvalidScope,
        );
    }
    reject(
        &mut store,
        plan(p, None, true, &[]),
        Error::MissingEssential,
    );
    reject(
        &mut store,
        plan(p, None, true, &[(a, true)]),
        Error::MissingEssential,
    );
    let first = sprint(&mut store, plan(p, None, true, &[(a, false)]));
    let both = sprint(&mut store, plan(second, None, true, &[(b, false)]));
    let second_id = current(&both);
    assert_eq!(both.projects[1].sprints[0].number, 1);
    reject(
        &mut store,
        SprintAction::End {
            project_id: p,
            id: second_id,
        },
        Error::SprintChanged,
    );
    let end = SprintAction::End {
        project_id: second,
        id: second_id,
    };
    assert_eq!(
        store
            .sprint_action(change(&first.version), end.clone())
            .unwrap_err(),
        Error::StaleWorkspace
    );
    let archived = store
        .set_project_archived(change(&both.version), second, true)
        .unwrap();
    reject(&mut store, end, Error::InvalidProject);
    let restored = store
        .set_project_archived(change(&archived.version), second, false)
        .unwrap();
    assert_eq!(restored.projects, both.projects);
}

#[test]
fn a_plan_validates_real_calendar_days_and_a_session_budget_and_can_be_discarded() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Search");
    let a = add(&mut store, p, "Test");
    for (goal, review, err) in [
        (" ", Review::Sessions { count: 1 }, Error::InvalidSprintGoal),
        (
            "Line\nbreak",
            Review::Sessions { count: 1 },
            Error::InvalidSprintGoal,
        ),
        (
            "Search",
            Review::Sessions { count: 0 },
            Error::InvalidReview,
        ),
        (
            "Search",
            Review::Sessions { count: 1000 },
            Error::InvalidReview,
        ),
        (
            "Search",
            Review::Date {
                date: "2027-02-29".into(),
            },
            Error::InvalidReview,
        ),
        (
            "Search",
            Review::Date {
                date: "2028-2-29".into(),
            },
            Error::InvalidReview,
        ),
    ] {
        reject(
            &mut store,
            SprintAction::Save {
                project_id: p,
                id: None,
                start: false,
                items: vec![],
                goal: goal.into(),
                review,
            },
            err,
        );
    }
    let draft = sprint(&mut store, plan(p, None, false, &[(a, false)]));
    let id = current(&draft);
    let done = commit(&mut store, movement(a, Done, None, None));
    assert!(done.projects[0].sprints[0].items.is_empty());
    let discarded = sprint(&mut store, SprintAction::Discard { project_id: p, id });
    assert!(discarded.projects[0].sprints.is_empty());
    assert_eq!(discarded.projects[0].tasks, done.projects[0].tasks);
    let new = sprint(&mut store, plan(p, None, false, &[]));
    assert_eq!(new.projects[0].sprints[0].number, 1);
    assert_ne!(current(&new), id);
}

#[test]
fn malformed_sprint_backups_never_reach_confirmation() {
    let root = tempdir().unwrap();
    let mut store = Store::open(&root.path().join("live")).unwrap();
    let p = project(&mut store, "One");
    let a = add(&mut store, p, "First");
    let other = project(&mut store, "Other");
    let b = add(&mut store, other, "Foreign");
    let before = sprint(&mut store, plan(p, None, true, &[(a, false)]));
    for (i, sql) in [
        "UPDATE sprints SET session_target = NULL, review_date = '2027-02-29'".to_string(),
        "UPDATE sprints SET goal = 'x' || char(0)".into(),
        "UPDATE sprints SET number = 4".into(),
        "UPDATE sprints SET ended_at_ms = 99".into(),
        "UPDATE sprint_items SET stage_at_end = 'done', title_at_end = 'Invalid'".into(),
        format!("UPDATE sprint_items SET task_id = '{b}'"),
    ]
    .into_iter()
    .enumerate()
    {
        let file = root.path().join(format!("bad-{i}.agility"));
        store.create_backup(&file).unwrap();
        Connection::open(&file)
            .unwrap()
            .execute_batch(&sql)
            .unwrap();
        assert_eq!(
            store.preview_restore(&file).unwrap_err(),
            Error::InvalidBackup,
            "{sql}"
        );
    }
    assert_eq!(store.home().unwrap().projects, before.projects);
}

fn log(project_id: Uuid, id: Uuid, note: &str) -> SprintAction {
    SprintAction::LogSession {
        project_id,
        id,
        note: note.into(),
    }
}

#[test]
fn only_explicit_writes_count_and_retries_focus_edits_and_restarts_do_not_change_the_log() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Search");
    let a = add(&mut store, p, "Filter by title");
    let before = sprint(&mut store, plan(p, None, true, &[(a, false)]));
    let id = current(&before);
    let focused = commit(&mut store, movement(a, InProgress, None, None));
    assert!(focused.projects[0].sprints[0].sessions.is_empty());
    let request = change(&focused.version);
    let action = log(p, id, "  Search works\n東京  ");
    let saved = store
        .sprint_action(request.clone(), action.clone())
        .unwrap();
    let replay = store.sprint_action(request, action.clone()).unwrap();
    assert_eq!(saved.version, replay.version);
    assert_eq!(saved.projects, replay.projects);
    assert_eq!(saved.focus_id, focused.focus_id);
    assert_eq!(saved.resume_id, focused.resume_id);
    assert_eq!(saved.projects[0].tasks, focused.projects[0].tasks);
    let logbook = &saved.projects[0].sprints[0].sessions;
    assert_eq!(logbook.len(), 1);
    assert_eq!(logbook[0].note, "Search works\n東京");
    assert!(logbook[0].logged_at > 0);
    assert_eq!(
        store
            .sprint_action(change(&focused.version), action)
            .unwrap_err(),
        Error::StaleWorkspace
    );
    let mut target = plan(p, Some(id), true, &[(a, false)]);
    if let SprintAction::Save { review, .. } = &mut target {
        *review = Review::Sessions { count: 1 };
    }
    let reached = sprint(&mut store, target);
    assert_eq!(&reached.projects[0].sprints[0].sessions, logbook);
    let extra = sprint(&mut store, log(p, id, "  "));
    let plan_after = &extra.projects[0].sprints[0];
    assert!(plan_after.ended_at.is_none());
    assert_eq!(plan_after.sessions.len(), 2);
    assert_eq!(plan_after.sessions[0].note, "");
    assert_eq!(plan_after.sessions[1], logbook[0]);
    let mut date = plan(p, Some(id), true, &[(a, false)]);
    if let SprintAction::Save { review, .. } = &mut date {
        *review = Review::Date {
            date: "2028-02-29".into(),
        };
    }
    sprint(&mut store, date);
    let updated = sprint(&mut store, log(p, id, "Try shortcut"));
    assert_eq!(
        &updated.projects[0].sprints[0].sessions[1..],
        &plan_after.sessions
    );
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    let reloaded = store.home().unwrap();
    assert_eq!(updated.projects, reloaded.projects);
    let remove = SprintAction::RemoveSession {
        project_id: p,
        id,
        session_id: plan_after.sessions[0].id.parse().unwrap(),
    };
    let request = change(&reloaded.version);
    let fixed = store
        .sprint_action(request.clone(), remove.clone())
        .unwrap();
    assert_eq!(
        fixed.projects,
        store
            .sprint_action(request, remove.clone())
            .unwrap()
            .projects
    );
    assert_eq!(fixed.projects[0].sprints[0].sessions.len(), 2);
    assert_eq!(
        fixed.projects[0].sprints[0].sessions[0].note,
        "Try shortcut"
    );
    assert_eq!(fixed.projects[0].sprints[0].sessions[1], logbook[0]);
    reject(&mut store, remove, Error::SprintChanged);
}

#[test]
fn only_the_matching_active_sprint_accepts_new_sessions_or_corrections() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "One");
    let a = add(&mut store, p, "First");
    let draft = sprint(&mut store, plan(p, None, false, &[(a, false)]));
    let id = current(&draft);
    reject(&mut store, log(p, id, ""), Error::SprintChanged);
    sprint(&mut store, plan(p, Some(id), true, &[(a, false)]));
    reject(
        &mut store,
        log(p, id, "bad\0note"),
        Error::InvalidSessionNote,
    );
    let saved = sprint(&mut store, log(p, id, "Confirmed"));
    let session_id = saved.projects[0].sprints[0].sessions[0].id.parse().unwrap();
    let q = project(&mut store, "Two");
    let b = add(&mut store, q, "Other");
    let other = current(&sprint(&mut store, plan(q, None, true, &[(b, false)])));
    reject(&mut store, log(q, id, ""), Error::SprintChanged);
    reject(
        &mut store,
        SprintAction::RemoveSession {
            project_id: q,
            id: other,
            session_id,
        },
        Error::SprintChanged,
    );
    let archived = store
        .set_project_archived(change(&store.home().unwrap().version), p, true)
        .unwrap();
    reject(&mut store, log(p, id, ""), Error::InvalidProject);
    store
        .set_project_archived(change(&archived.version), p, false)
        .unwrap();
    sprint(&mut store, SprintAction::End { project_id: p, id });
    reject(&mut store, log(p, id, ""), Error::SprintChanged);
    reject(
        &mut store,
        SprintAction::RemoveSession {
            project_id: p,
            id,
            session_id,
        },
        Error::SprintChanged,
    );
    let next = sprint(&mut store, plan(p, None, true, &[(a, false)]));
    let project = next
        .projects
        .iter()
        .find(|project| project.id == p.to_string())
        .unwrap();
    assert!(project.sprints[0].sessions.is_empty());
    assert_eq!(
        project.sprints[1].sessions,
        saved.projects[0].sprints[0].sessions
    );
}

#[test]
fn a_damaged_session_or_one_in_a_draft_cannot_be_imported() {
    let root = tempdir().unwrap();
    let mut store = Store::open(&root.path().join("live")).unwrap();
    let p = project(&mut store, "Search");
    let a = add(&mut store, p, "Search");
    let started = sprint(&mut store, plan(p, None, true, &[(a, false)]));
    let before = sprint(&mut store, log(p, current(&started), "Saved"));
    for (i, sql) in [
        "UPDATE sprints SET started_at_ms = NULL",
        "UPDATE work_sessions SET logged_at_ms = 0",
        "UPDATE work_sessions SET logged_rev = 999",
        "UPDATE work_sessions SET id = 'bad'",
        "UPDATE work_sessions SET note = 'bad' || char(0)",
        "UPDATE work_sessions SET note = CAST(x'ff' AS TEXT)",
    ]
    .into_iter()
    .enumerate()
    {
        let file = root.path().join(format!("damaged-{i}.agility"));
        store.create_backup(&file).unwrap();
        Connection::open(&file).unwrap().execute_batch(sql).unwrap();
        assert_eq!(
            store.preview_restore(&file).unwrap_err(),
            Error::InvalidBackup,
            "{sql}"
        );
    }
    assert_eq!(store.home().unwrap().projects, before.projects);
}
