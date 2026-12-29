#[allow(dead_code)]
mod common;

use agility::{
    domain::{
        Assessment, Error, ExperimentOutcome, GoalOutcome, Reflection, RetroAction, Review,
        Selection, SprintAction, TaskAction,
    },
    storage::Store,
};
use common::*;
use tempfile::tempdir;
use uuid::Uuid;

fn save(project_id: Uuid, id: Option<Uuid>, reflection: Reflection, finish: bool) -> TaskAction {
    TaskAction::Retro {
        project_id,
        action: RetroAction::Save {
            id,
            reflection,
            finish,
        },
    }
}
fn discard(project_id: Uuid, id: Uuid) -> TaskAction {
    TaskAction::Retro {
        project_id,
        action: RetroAction::Discard { id },
    }
}

fn reflection() -> Reflection {
    Reflection {
        sprint_id: None,
        outcome: None,
        worked: "Short sessions".into(),
        friction: "".into(),
        improvement: "Test on Linux".into(),
    }
}

#[test]
fn draft_resume_and_confirmation_keep_the_chain_of_improvements() {
    let tmp = tempdir().unwrap();
    let root = tmp.path().join("live");
    let mut store = Store::open(&root).unwrap();
    let p = project(&mut store, "Agility");
    let mut partial = reflection();
    partial.improvement.clear();
    let draft = commit(&mut store, save(p, None, partial.clone(), false));
    let id = draft.projects[0].retrospectives[0].id;
    assert_eq!(
        store
            .task_action(change(&draft.version), save(p, Some(id), partial, true))
            .unwrap_err(),
        Error::InvalidReflection
    );
    assert_eq!(
        store
            .task_action(change(&draft.version), save(p, None, reflection(), false))
            .unwrap_err(),
        Error::InvalidReflection
    );
    drop(store);
    let mut store = Store::open(&root).unwrap();
    let before = store.home().unwrap();
    assert_eq!(before.projects, draft.projects);
    let request = change(&before.version);
    let finish = save(p, Some(id), reflection(), true);
    let completed = store.task_action(request.clone(), finish.clone()).unwrap();
    assert_eq!(
        store.task_action(request, finish).unwrap().projects,
        completed.projects
    );
    for action in [
        discard(p, id),
        save(p, Some(id), reflection(), false),
        save(p, None, reflection(), true),
    ] {
        assert_eq!(
            store
                .task_action(change(&completed.version), action)
                .unwrap_err(),
            Error::InvalidReflection
        );
    }
    let mut next = reflection();
    next.outcome = Some(ExperimentOutcome::Helped);
    next.improvement = "Use a clean build".into();
    let home = commit(&mut store, save(p, None, next, true));
    let rows = &home.projects[0].retrospectives;
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].previous, rows[1].reflection.improvement);
    let draft = commit(&mut store, save(p, None, reflection(), false));
    let cleared = commit(
        &mut store,
        discard(p, draft.projects[0].retrospectives[0].id),
    );
    assert_eq!(home.projects, cleared.projects);
    let path = tmp.path().join("history.agility");
    store.create_backup(&path).unwrap();
    let token = store.preview_restore(&path).unwrap().token;
    assert_eq!(store.apply_restore(token).unwrap().projects, home.projects);
    rusqlite::Connection::open(&path)
        .unwrap()
        .execute(
            "UPDATE retrospectives SET previous='different' WHERE outcome IS NOT NULL",
            [],
        )
        .unwrap();
    assert_eq!(
        store.preview_restore(&path).unwrap_err(),
        Error::InvalidBackup
    );
}

#[test]
fn only_a_closed_sprint_in_this_project_can_be_linked_and_the_first_prompt_reuses_its_review() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(tmp.path()).unwrap();
    let q = project(&mut store, "Other");
    let p = project(&mut store, "Agility");
    let t = add(&mut store, p, "Review");
    let running = store
        .sprint_action(
            change(&store.home().unwrap().version),
            SprintAction::Save {
                project_id: p,
                id: None,
                goal: "Verify".into(),
                review: Review::Goal {},
                items: vec![Selection {
                    task_id: t,
                    optional: false,
                }],
                start: true,
            },
        )
        .unwrap();
    let id = running.projects[0].sprints[0].id.parse().unwrap();
    let mut input = reflection();
    input.sprint_id = Some(id);
    assert_eq!(
        store
            .task_action(
                change(&running.version),
                save(p, None, input.clone(), false)
            )
            .unwrap_err(),
        Error::InvalidReflection
    );
    let closed = store
        .sprint_action(
            change(&running.version),
            SprintAction::Review {
                project_id: p,
                id,
                assessment: Assessment {
                    outcome: Some(GoalOutcome::Partial),
                    result: String::new(),
                    improvement: "Start smaller".into(),
                },
                end: true,
            },
        )
        .unwrap();
    assert_eq!(
        store
            .task_action(change(&closed.version), save(q, None, input.clone(), false))
            .unwrap_err(),
        Error::InvalidReflection
    );
    assert_eq!(
        store
            .task_action(change(&closed.version), save(p, None, input.clone(), true))
            .unwrap_err(),
        Error::InvalidReflection
    );
    input.outcome = Some(ExperimentOutcome::Untested);
    let home = commit(&mut store, save(p, None, input, true));
    assert_eq!(home.projects[0].retrospectives[0].previous, "Start smaller");
    assert_eq!(home.projects[0].sprints, closed.projects[0].sprints);
}
