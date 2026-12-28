#[allow(dead_code)]
mod common;

use agility::{
    domain::{Error, Milestone, ReleasePlan, RoadmapAction, TaskAction, VersionTask},
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn plan(name: &str, task: Option<Uuid>) -> ReleasePlan {
    ReleasePlan {
        name: name.into(),
        target: Some("2028-02-29".into()),
        goals: vec!["Ship offline".into(), "Reopen a project".into()],
        milestones: vec![Milestone {
            name: "Review".into(),
            done: true,
        }],
        scope: task
            .into_iter()
            .map(|task_id| VersionTask {
                task_id,
                required: false,
            })
            .collect(),
    }
}

fn act(project_id: Uuid, action: RoadmapAction) -> TaskAction {
    TaskAction::Roadmap { project_id, action }
}

fn save(project: Uuid, id: Option<Uuid>, plan: ReleasePlan) -> TaskAction {
    act(project, RoadmapAction::Save { id, plan })
}

#[test]
fn moving_scope_preserves_work_and_retries_are_idempotent() {
    let dir = tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let p = project(&mut store, "Agility");
    let task = add(&mut store, p, "Feedback");
    let request = change(&store.home().unwrap().version);
    let action = save(p, None, plan("Beta", Some(task)));
    let home = store.task_action(request.clone(), action.clone()).unwrap();
    let first = home.projects[0].versions[0].id;
    assert_eq!(
        store.task_action(request, action).unwrap().projects,
        home.projects
    );
    let next = commit(&mut store, save(p, None, plan("1.0", None)));
    let later = next.projects[0].versions[1].id;
    let moved = commit(
        &mut store,
        act(
            p,
            RoadmapAction::Move {
                id: first,
                task_id: task,
                destination: Some(later),
            },
        ),
    );
    let versions = &moved.projects[0].versions;
    assert!(versions[0].plan.scope.is_empty());
    assert_eq!(versions[1].plan, plan("1.0", Some(task)));
    assert_eq!(moved.projects[0].tasks, home.projects[0].tasks);
    drop(store);
    let mut store = Store::open(dir.path()).unwrap();
    assert_eq!(store.home().unwrap().projects, moved.projects);
    let edited = commit(&mut store, save(p, Some(later), plan("RC", Some(task))));
    assert_eq!(edited.projects[0].versions[1].id, later);
    let unscheduled = commit(
        &mut store,
        act(
            p,
            RoadmapAction::Move {
                id: later,
                task_id: task,
                destination: None,
            },
        ),
    );
    assert!(unscheduled.projects[0].versions[1].plan.scope.is_empty());
    commit(&mut store, save(p, Some(first), plan("Beta", Some(task))));
    let removed = commit(&mut store, act(p, RoadmapAction::Remove { id: first }));
    assert_eq!(removed.projects[0].versions.len(), 1);
    assert_eq!(removed.projects[0].tasks, home.projects[0].tasks);
}

#[test]
fn bad_dates_duplicates_and_cross_project_edits_roll_back_the_whole_plan() {
    let dir = tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let other = project(&mut store, "Other");
    let foreign = add(&mut store, other, "Foreign");
    let remote =
        commit(&mut store, save(other, None, plan("Beta", None))).projects[0].versions[0].id;
    let p = project(&mut store, "Agility");
    let task = add(&mut store, p, "Feedback");
    let before = commit(&mut store, save(p, None, plan("Beta", Some(task))));
    let id = before.projects[0].versions[0].id;
    let mut bad = plan("RC", None);
    bad.target = Some("2027-02-29".into());
    let mut twice = plan("RC", Some(task));
    twice.scope.push(twice.scope[0].clone());
    for (action, error) in [
        (save(p, None, bad), Error::InvalidVersion),
        (save(p, Some(id), twice), Error::InvalidVersion),
        (save(p, None, plan("beta", None)), Error::DuplicateVersion),
        (
            save(p, None, plan("RC", Some(task))),
            Error::VersionConflict,
        ),
        (
            save(p, Some(id), plan("RC", Some(foreign))),
            Error::InvalidTask,
        ),
        (
            act(
                p,
                RoadmapAction::Move {
                    id,
                    task_id: task,
                    destination: Some(remote),
                },
            ),
            Error::InvalidVersion,
        ),
        (
            act(other, RoadmapAction::Remove { id }),
            Error::InvalidVersion,
        ),
    ] {
        assert_eq!(
            store
                .task_action(change(&before.version), action)
                .unwrap_err(),
            error
        );
        assert_eq!(store.home().unwrap().projects, before.projects);
    }
    let export = tempdir().unwrap();
    let file = export.path().join("bad.agility");
    store.create_backup(&file).unwrap();
    Connection::open(&file)
        .unwrap()
        .execute("UPDATE version_tasks SET task_id=?1", [foreign.to_string()])
        .unwrap();
    assert_eq!(
        store.preview_restore(&file).unwrap_err(),
        Error::InvalidBackup
    );
    let archived = store
        .set_project_archived(change(&before.version), p, true)
        .unwrap();
    assert_eq!(
        store
            .task_action(
                change(&archived.version),
                act(p, RoadmapAction::Remove { id })
            )
            .unwrap_err(),
        Error::InvalidProject
    );
}
