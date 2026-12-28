mod common;

use agility::{
    domain::{Criterion, Error, Finish, Home, Level, NoteChange, Plan, Stage, Task, TaskAction},
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn item(home: &Home, id: Uuid) -> &Task {
    home.projects
        .iter()
        .flat_map(|p| &p.tasks)
        .find(|t| t.id == id.to_string())
        .unwrap()
}

fn edit(id: Uuid, level: Level, parent_id: Option<Uuid>) -> TaskAction {
    let mut details = input(level.code());
    details.plan = Plan {
        level,
        parent_id,
        estimate_minutes: Some(95),
        criteria: vec![
            Criterion {
                description: "Opens when offline".into(),
                met: false,
            },
            Criterion {
                description: "Supports keyboard navigation".into(),
                met: true,
            },
        ],
    };
    TaskAction::Edit { id, details }
}

#[test]
fn child_completion_and_acceptance_do_not_change_parents_notes_checks_or_status() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Desktop");
    let epic = add(&mut store, p, "Offline");
    let story = add(&mut store, p, "Open");
    let sub = add(&mut store, p, "Verify");
    commit(&mut store, edit(epic, Level::Epic, None));
    commit(&mut store, edit(story, Level::Story, Some(epic)));
    commit(&mut store, edit(sub, Level::Subtask, Some(story)));
    commit(
        &mut store,
        TaskAction::SaveCheck {
            id: story,
            check_id: None,
            label: "Manual review".into(),
        },
    );
    commit(&mut store, movement(story, Stage::InProgress, None, None));
    let before = finish(
        &mut store,
        story,
        Finish::Save {
            note: NoteChange::Keep,
            pause: false,
        },
    );
    let checked = commit(
        &mut store,
        TaskAction::SetCriterion {
            id: sub,
            index: 0,
            met: true,
        },
    );
    assert!(item(&checked, sub).plan.criteria.iter().all(|c| c.met));
    let done = commit(&mut store, movement(sub, Stage::Done, None, None));
    assert_eq!(item(&done, epic), item(&before, epic));
    assert_eq!(item(&done, story), item(&before, story));
    assert_eq!(item(&done, sub).plan.parent_id, Some(story));
    assert_eq!(done.focus_id, Some(story.to_string()));
    drop(store);
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    assert_eq!(done.projects, store.home().unwrap().projects);
    let backup = tmp.path().join("plan.agility");
    store.create_backup(&backup).unwrap();
    commit(
        &mut store,
        TaskAction::Edit {
            id: sub,
            details: input("Detached"),
        },
    );
    let token = store.preview_restore(&backup).unwrap().token;
    let restored = store.apply_restore(token).unwrap();
    assert_eq!(done.projects, restored.projects);
}

#[test]
fn invalid_hierarchy_and_estimates_leave_the_workspace_untouched() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Desktop");
    let parent = add(&mut store, p, "Group");
    let child = add(&mut store, p, "Card");
    let other = project(&mut store, "Other");
    let foreign = add(&mut store, other, "Elsewhere");
    let before = commit(&mut store, edit(child, Level::Subtask, Some(parent)));
    let mut bad_estimate = edit(child, Level::Story, None);
    if let TaskAction::Edit { details, .. } = &mut bad_estimate {
        details.plan.estimate_minutes = Some(0);
    }
    let mut duplicate = edit(child, Level::Story, None);
    if let TaskAction::Edit { details, .. } = &mut duplicate {
        details.plan.criteria.push(details.plan.criteria[0].clone());
    }
    for (action, error) in [
        (
            edit(child, Level::Subtask, Some(child)),
            Error::InvalidParent,
        ),
        (
            edit(child, Level::Subtask, Some(foreign)),
            Error::InvalidParent,
        ),
        (edit(child, Level::Subtask, None), Error::InvalidParent),
        (edit(parent, Level::Epic, None), Error::HasChildren),
        (
            edit(parent, Level::Subtask, Some(child)),
            Error::InvalidParent,
        ),
        (
            edit(child, Level::Story, Some(parent)),
            Error::InvalidParent,
        ),
        (edit(child, Level::Epic, Some(parent)), Error::InvalidParent),
        (
            TaskAction::SetCriterion {
                id: child,
                index: 2,
                met: true,
            },
            Error::InvalidCriteria,
        ),
        (bad_estimate, Error::InvalidEstimate),
        (duplicate, Error::InvalidCriteria),
    ] {
        assert_eq!(
            store
                .task_action(change(&before.version), action)
                .unwrap_err(),
            error
        );
        assert_eq!(store.home().unwrap().projects, before.projects);
        assert_eq!(store.home().unwrap().version, before.version);
    }
    let archived = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: parent,
            archived: true,
        },
    );
    assert_eq!(item(&archived, child).plan.parent_id, Some(parent));
    commit(&mut store, edit(child, Level::Subtask, Some(parent)));
    let unlinked = commit(&mut store, edit(child, Level::Story, None));
    assert_eq!(
        store
            .task_action(
                change(&unlinked.version),
                edit(child, Level::Subtask, Some(parent))
            )
            .unwrap_err(),
        Error::InvalidParent
    );
    let back = commit(
        &mut store,
        TaskAction::Archive {
            proceed_limit: false,
            id: parent,
            archived: false,
        },
    );
    assert_eq!(item(&back, child).plan.parent_id, None);
}

#[test]
fn malformed_hierarchy_in_a_portable_backup_never_changes_the_live_project() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Desktop");
    let parent = add(&mut store, p, "Group");
    let child = add(&mut store, p, "Card");
    let other = project(&mut store, "Other");
    let foreign = add(&mut store, other, "Outside");
    let before = commit(&mut store, edit(child, Level::Subtask, Some(parent)));
    for (i, sql) in [
        format!("UPDATE task_plans SET parent_id='{foreign}'"),
        "UPDATE task_plans SET level='story'".into(),
        "UPDATE acceptance_criteria SET position=7 WHERE position=1".into(),
        "UPDATE acceptance_criteria SET description=' trailing' WHERE position=0".into(),
    ]
    .into_iter()
    .enumerate()
    {
        let path = tmp.path().join(format!("corrupt-{i}.agility"));
        store.create_backup(&path).unwrap();
        Connection::open(&path)
            .unwrap()
            .execute_batch(&sql)
            .unwrap();
        assert_eq!(
            store.preview_restore(&path).unwrap_err(),
            Error::InvalidBackup
        );
        assert_eq!(store.home().unwrap().projects, before.projects);
    }
}
