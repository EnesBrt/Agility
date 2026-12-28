#[allow(dead_code)]
mod common;

use agility::{
    domain::{
        Error, Milestone, ReleaseCheck, ReleasePlan, ReleaseReview, ReleaseStatus, RoadmapAction,
        Stage, TaskAction, VersionTask,
    },
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use tempfile::tempdir;
use uuid::Uuid;

fn action(project_id: Uuid, action: RoadmapAction) -> TaskAction {
    TaskAction::Roadmap { project_id, action }
}
fn prepare(store: &mut Store, p: Uuid, req: Uuid, extra: Uuid) -> Uuid {
    let plan = ReleasePlan {
        name: "1.0".into(),
        target: None,
        goals: vec![],
        milestones: vec![Milestone {
            name: "Verify Linux".into(),
            done: false,
        }],
        scope: vec![
            VersionTask {
                task_id: req,
                required: true,
            },
            VersionTask {
                task_id: extra,
                required: false,
            },
        ],
    };
    commit(store, action(p, RoadmapAction::Save { id: None, plan })).projects[0].versions[0].id
}
fn form(status: ReleaseStatus) -> ReleaseReview {
    ReleaseReview {
        date: "2026-01-30".into(),
        summary: "First release".into(),
        risks: "One device tested".into(),
        checks: vec![ReleaseCheck {
            label: "Launch".into(),
            status,
        }],
        omitted: vec![],
    }
}

#[test]
fn required_scope_and_release_checks_are_enforced_inside_the_transaction() {
    let root = tempdir().unwrap();
    let mut store = Store::open(root.path()).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "First");
    let b = add(&mut store, p, "Later");
    let id = prepare(&mut store, p, a, b);
    let submit = |status, ship, acknowledge| {
        action(
            p,
            RoadmapAction::Review {
                id,
                review: form(status),
                ship,
                acknowledge,
            },
        )
    };
    let draft = commit(&mut store, submit(ReleaseStatus::Failed, false, false));
    drop(store);
    let mut store = Store::open(root.path()).unwrap();
    assert_eq!(store.home().unwrap().projects, draft.projects);
    assert_eq!(
        store
            .task_action(
                change(&store.home().unwrap().version),
                submit(ReleaseStatus::Passed, true, true)
            )
            .unwrap_err(),
        Error::ReleaseNotReady
    );
    let before = commit(&mut store, movement(a, Stage::Done, None, None));
    for status in [ReleaseStatus::Failed, ReleaseStatus::Pending] {
        assert_eq!(
            store
                .task_action(change(&before.version), submit(status, true, true))
                .unwrap_err(),
            Error::ReleaseNotReady
        );
    }
    assert_eq!(
        store
            .task_action(
                change(&before.version),
                submit(ReleaseStatus::Passed, true, false)
            )
            .unwrap_err(),
        Error::ReleaseRisk
    );
    for task in [b, a, Uuid::new_v4()] {
        let mut review = form(ReleaseStatus::Passed);
        review.omitted.push(task);
        assert_eq!(
            store
                .task_action(
                    change(&before.version),
                    action(
                        p,
                        RoadmapAction::Review {
                            id,
                            review,
                            ship: true,
                            acknowledge: true
                        }
                    )
                )
                .unwrap_err(),
            Error::InvalidRelease
        );
    }
    assert_eq!(store.home().unwrap().projects, before.projects);
    let request = change(&before.version);
    let shipped = store
        .task_action(request.clone(), submit(ReleaseStatus::Passed, true, true))
        .unwrap();
    assert_eq!(
        store
            .task_action(request, submit(ReleaseStatus::Passed, true, true))
            .unwrap()
            .projects,
        shipped.projects
    );
    let version = &shipped.projects[0].versions[0];
    assert!(version.plan.scope.is_empty());
    assert_eq!(version.release.warnings.len(), 2);
    assert_eq!(version.release.shipment.as_ref().unwrap().changes.len(), 1);
    assert_eq!(shipped.projects[0].tasks, before.projects[0].tasks);
    for change_request in [
        submit(ReleaseStatus::Passed, false, false),
        action(p, RoadmapAction::Remove { id }),
        action(
            p,
            RoadmapAction::Save {
                id: Some(id),
                plan: version.plan.clone(),
            },
        ),
    ] {
        assert_eq!(
            store
                .task_action(change(&shipped.version), change_request)
                .unwrap_err(),
            Error::InvalidVersion
        );
    }
}

#[test]
fn immutable_changes_survive_task_edits_and_restore_but_a_damaged_release_is_rejected() {
    let tmp = tempdir().unwrap();
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let id = prepare(&mut store, p, a, b);
    for t in [a, b] {
        commit(&mut store, movement(t, Stage::Done, None, None));
    }
    let mut review = form(ReleaseStatus::Passed);
    review.omitted.push(b);
    let shipped = commit(
        &mut store,
        action(
            p,
            RoadmapAction::Review {
                id,
                review,
                ship: true,
                acknowledge: true,
            },
        ),
    );
    let original = &shipped.projects[0].versions[0].release;
    assert_eq!(original.shipment.as_ref().unwrap().changes.len(), 2);
    commit(&mut store, movement(a, Stage::Backlog, None, None));
    let changed = commit(
        &mut store,
        TaskAction::Edit {
            id: a,
            details: input("Renamed"),
        },
    );
    assert_eq!(changed.projects[0].versions[0].release, *original);
    let path = tmp.path().join("release.agility");
    store.create_backup(&path).unwrap();
    let token = store.preview_restore(&path).unwrap().token;
    assert_eq!(
        store.apply_restore(token).unwrap().projects,
        changed.projects
    );
    Connection::open(&path)
        .unwrap()
        .execute("UPDATE release_checks SET status='failed'", [])
        .unwrap();
    assert_eq!(
        store.preview_restore(&path).unwrap_err(),
        Error::InvalidBackup
    );
}

#[test]
fn deselection_follows_the_draft_and_is_removed_when_work_moves_out() {
    let dir = tempdir().unwrap();
    let mut store = Store::open(dir.path()).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "One");
    let b = add(&mut store, p, "Two");
    let id = prepare(&mut store, p, a, b);
    commit(&mut store, movement(b, Stage::Done, None, None));
    let mut review = form(ReleaseStatus::Failed);
    review.omitted.push(b);
    commit(
        &mut store,
        action(
            p,
            RoadmapAction::Review {
                id,
                review,
                ship: false,
                acknowledge: false,
            },
        ),
    );
    let updated = commit(
        &mut store,
        action(
            p,
            RoadmapAction::Move {
                id,
                task_id: b,
                destination: None,
            },
        ),
    );
    assert_eq!(
        updated.projects[0].versions[0].release.review,
        Some(form(ReleaseStatus::Failed))
    );
}
