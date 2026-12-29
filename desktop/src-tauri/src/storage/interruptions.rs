//! Stop a real SQLite writer without unwinding its transaction. The hook and
//! subprocess driver only exist in the test binary.
use std::{
    env,
    path::Path,
    process::{self, Command},
    sync::Mutex,
};

use rusqlite::hooks::Action;
use tempfile::tempdir;
use uuid::Uuid;

use super::Store;
use crate::domain::{
    Assessment, Change, Details, Error, GoalOutcome, Home, Kind, Priority, ProjectInput,
    ReleaseCheck, ReleasePlan, ReleaseReview, ReleaseStatus, Review, RoadmapAction, Selection,
    SprintAction, Stage, TaskAction, VersionTask,
};

fn change(store: &Store) -> Change {
    Change {
        version: store.home().unwrap().version,
        operation_id: Uuid::new_v4(),
    }
}

fn project(store: &mut Store, name: &str, goal: String) {
    store
        .save_project(
            change(store),
            ProjectInput {
                id: None,
                name: name.into(),
                goal,
                definition: Some(vec!["Run tests".into(), "Review the diff".into()]),
            },
        )
        .unwrap();
}

fn move_last(store: &mut Store) {
    let home = store.home().unwrap();
    let tasks = &home.projects[0].tasks;
    store
        .task_action(
            change(store),
            TaskAction::Move {
                column_id: None,
                proceed_limit: false,
                proceed_blocked: false,
                id: tasks.last().unwrap().id.parse().unwrap(),
                stage: Stage::Backlog,
                before: Some(tasks[0].id.parse().unwrap()),
                confirm_focus: None,
                skip_pending: false,
            },
        )
        .unwrap();
}

fn start_sprint(store: &mut Store) -> Home {
    let home = store.home().unwrap();
    let project = &home.projects[0];
    let items = project
        .tasks
        .iter()
        .map(|task| Selection {
            task_id: task.id.parse().unwrap(),
            optional: false,
        })
        .collect();
    store
        .sprint_action(
            change(store),
            SprintAction::Save {
                project_id: project.id.parse().unwrap(),
                id: None,
                goal: "Save all selected cards".into(),
                review: Review::Sessions { count: 5 },
                items,
                start: true,
            },
        )
        .unwrap()
}

fn review_sprint(store: &mut Store, end: bool) -> Home {
    let home = store.home().unwrap();
    let project = &home.projects[0];
    store
        .sprint_action(
            change(store),
            SprintAction::Review {
                project_id: project.id.parse().unwrap(),
                id: project.sprints[0].id.parse().unwrap(),
                assessment: Assessment {
                    outcome: end.then_some(GoalOutcome::Partial),
                    result: if end {
                        "Final".repeat(4096)
                    } else {
                        "Keep the draft".into()
                    },
                    improvement: "".into(),
                },
                end,
            },
        )
        .unwrap()
}

fn prepare_release(store: &mut Store) {
    let home = store.home().unwrap();
    let project = &home.projects[0];
    let mut scope = Vec::new();
    for task in project.tasks.iter().take(3) {
        let id = task.id.parse().unwrap();
        store
            .task_action(
                change(store),
                TaskAction::Move {
                    id,
                    stage: Stage::Done,
                    before: None,
                    column_id: None,
                    confirm_focus: None,
                    skip_pending: true,
                    proceed_limit: false,
                    proceed_blocked: false,
                },
            )
            .unwrap();
        scope.push(VersionTask {
            task_id: id,
            required: true,
        });
    }
    let plan = ReleasePlan {
        name: "One".into(),
        target: None,
        goals: vec![],
        milestones: vec![],
        scope,
    };
    store
        .task_action(
            change(store),
            TaskAction::Roadmap {
                project_id: project.id.parse().unwrap(),
                action: RoadmapAction::Save { id: None, plan },
            },
        )
        .unwrap();
}

fn release(store: &mut Store, ship: bool) -> Home {
    let home = store.home().unwrap();
    let project = &home.projects[0];
    let review = ReleaseReview {
        date: "2026-12-29".into(),
        summary: if ship { "Released" } else { "Draft" }.into(),
        checks: vec![ReleaseCheck {
            label: "Launch".into(),
            status: ReleaseStatus::Passed,
        }],
        omitted: vec![],
        risks: String::new(),
    };
    store
        .task_action(
            change(store),
            TaskAction::Roadmap {
                project_id: project.id.parse().unwrap(),
                action: RoadmapAction::Review {
                    id: project.versions[0].id,
                    review,
                    ship,
                    acknowledge: ship,
                },
            },
        )
        .unwrap()
}

const CRASH: i32 = 86;

// Keep the child process launch separate from other tests that close and
// immediately reacquire a file lock. A fork can briefly share an open lock.
static INTERRUPTION_TEST: Mutex<()> = Mutex::new(());

fn simulate_exit(folder: &Path, phase: &str) -> ! {
    let mut store = Store::open(&folder.join("live")).unwrap();
    // Force page spills so reopening must handle a hot rollback journal.
    store
        .db
        .execute_batch("PRAGMA cache_size = 2; PRAGMA cache_spill = ON;")
        .unwrap();
    if phase == "release" {
        // Stop after two of three changelog rows, before the release commits.
        let mut rows = 0;
        store
            .db
            .update_hook(Some(move |event: Action, _: &str, table: &str, _: i64| {
                if table == "shipped_tasks" && event == Action::SQLITE_INSERT {
                    rows += 1;
                    if rows == 2 {
                        process::exit(CRASH);
                    }
                }
            }))
            .unwrap();
        release(&mut store, true);
        panic!("release interruption did not fire");
    }
    if phase == "restore" {
        let token = store
            .preview_restore(&folder.join("incoming.agility"))
            .unwrap()
            .token;
        store
            .db
            .update_hook(Some(|event: Action, _: &str, table: &str, _: i64| {
                if event == Action::SQLITE_INSERT && table == "workspace_meta" {
                    process::exit(CRASH);
                }
            }))
            .unwrap();
        store.apply_restore(token).unwrap();
        panic!("restore interruption did not fire");
    }
    if phase == "move" {
        let mut changes = 0;
        store
            .db
            .update_hook(Some(move |_: Action, _: &str, table: &str, _: i64| {
                if table == "tasks" {
                    changes += 1;
                    if changes == 12 {
                        process::exit(CRASH);
                    }
                }
            }))
            .unwrap();
    }
    if phase == "sprint" {
        store
            .db
            .update_hook(Some(|event: Action, _: &str, table: &str, _: i64| {
                if table == "sprint_items" && event == Action::SQLITE_INSERT {
                    process::exit(CRASH);
                }
            }))
            .unwrap();
        start_sprint(&mut store);
        panic!("sprint interruption did not fire");
    }
    if phase == "session" {
        let home = store.home().unwrap();
        let project = &home.projects[0];
        store
            .db
            .update_hook(Some(|event: Action, _: &str, table: &str, _: i64| {
                if table == "work_sessions" && event == Action::SQLITE_INSERT {
                    process::exit(CRASH);
                }
            }))
            .unwrap();
        store
            .sprint_action(
                change(&store),
                SprintAction::LogSession {
                    project_id: project.id.parse().unwrap(),
                    id: project.sprints[0].id.parse().unwrap(),
                    note: "Interrupted".repeat(4096),
                },
            )
            .unwrap();
        panic!("session interruption did not fire");
    }
    if phase == "review" {
        // The review was written and only part of the closing snapshot exists.
        store
            .db
            .update_hook(Some(|event: Action, _: &str, table: &str, _: i64| {
                if table == "sprint_items" && event == Action::SQLITE_UPDATE {
                    process::exit(CRASH);
                }
            }))
            .unwrap();
        review_sprint(&mut store, true);
        panic!("review interruption did not fire");
    }
    if phase == "checklist" {
        let id = store.home().unwrap().projects[0].tasks[0]
            .id
            .parse()
            .unwrap();
        store
            .db
            .update_hook(Some(|event: Action, _: &str, table: &str, _: i64| {
                if table == "task_checks" && event == Action::SQLITE_INSERT {
                    process::exit(CRASH);
                }
            }))
            .unwrap();
        store
            .task_action(
                change(&store),
                TaskAction::Move {
                    column_id: None,
                    proceed_limit: false,
                    proceed_blocked: false,
                    id,
                    stage: Stage::Testing,
                    before: None,
                    confirm_focus: None,
                    skip_pending: false,
                },
            )
            .unwrap();
        panic!("checklist interruption did not fire");
    }
    move_last(&mut store);
    assert_eq!(phase, "committed", "move interruption did not fire");
    process::exit(CRASH)
}

#[test]
fn interrupted_writes_reopen_as_one_complete_board() {
    let _guard = INTERRUPTION_TEST.lock().unwrap();
    const CHILD: &str = "AGILITY_INTERRUPTION_PHASE";
    if let Ok(phase) = env::var(CHILD) {
        let folder = env::current_dir().unwrap();
        assert!(folder.join("disposable-test").is_file());
        simulate_exit(&folder, &phase);
    }
    let tmp = tempdir().unwrap();
    let folder = tmp.path();
    let live = folder.join("live");
    std::fs::File::create_new(folder.join("disposable-test")).unwrap();
    let mut store = Store::open(&live).unwrap();
    store
        .create_backup(&folder.join("incoming.agility"))
        .unwrap();
    project(&mut store, "Keep me", String::new());
    let project_id = store.home().unwrap().projects[0].id.parse().unwrap();
    for number in 1..=24 {
        store
            .task_action(
                change(&store),
                TaskAction::Add {
                    proceed_limit: false,
                    project_id,
                    details: Details {
                        plan: Default::default(),
                        labels: vec![],
                        title: format!("Card {number}"),
                        description: "x".repeat(4096),
                        kind: Kind::Idea,
                        priority: Priority::Normal,
                    },
                },
            )
            .unwrap();
    }
    let initial = store.home().unwrap();
    drop(store);

    let interrupted = |phase: &str| {
        let result = Command::new(env::current_exe().unwrap())
            .args([
                "--exact",
                "storage::interruptions::interrupted_writes_reopen_as_one_complete_board",
            ])
            .current_dir(folder)
            .env(CHILD, phase)
            .env("TEMP", folder)
            .env("TMP", folder)
            .env("TMPDIR", folder)
            .output()
            .unwrap();
        assert_eq!(result.status.code(), Some(CRASH), "{phase}: {result:?}");
        if phase != "committed" {
            assert!(live.join("workspace.sqlite3-journal").is_file());
        }
        Store::open(&live).unwrap().home().unwrap()
    };
    for phase in ["move", "checklist", "sprint", "restore", "committed"] {
        let reopened = interrupted(phase);
        if phase == "committed" {
            let mut expected = initial.projects[0].tasks.iter().collect::<Vec<_>>();
            expected.rotate_right(1);
            assert_eq!(
                reopened.projects[0].tasks.iter().collect::<Vec<_>>(),
                expected
            );
            assert_eq!(reopened.version.revision, "26");
        } else {
            assert_eq!(reopened.projects, initial.projects);
            assert_eq!(reopened.version.revision, initial.version.revision);
        }
    }
    let started = start_sprint(&mut Store::open(&live).unwrap());
    let reopened = interrupted("session");
    assert_eq!(reopened.projects, started.projects);
    assert_eq!(reopened.version.revision, started.version.revision);
    let draft = review_sprint(&mut Store::open(&live).unwrap(), false);
    let reopened = interrupted("review");
    assert_eq!(reopened.projects, draft.projects);
    assert_eq!(reopened.version.revision, draft.version.revision);

    let mut store = Store::open(&live).unwrap();
    prepare_release(&mut store);
    let draft = release(&mut store, false);
    drop(store);
    let reopened = interrupted("release");
    assert_eq!(reopened.projects, draft.projects);
    assert_eq!(reopened.version.revision, draft.version.revision);
    let shipped = release(&mut Store::open(&live).unwrap(), true);
    let record = &shipped.projects[0].versions[0].release;
    assert_eq!(record.shipment.as_ref().unwrap().changes.len(), 3);
    assert_eq!(
        Store::open(&live).unwrap().home().unwrap().projects,
        shipped.projects
    );
}

#[test]
fn full_database_rolls_back_the_whole_upgrade_and_can_reopen() {
    let _guard = INTERRUPTION_TEST.lock().unwrap();
    let root = tempdir().unwrap();
    let mut db = rusqlite::Connection::open(root.path().join(super::LIVE)).unwrap();
    super::configure(&db).unwrap();
    super::write_settings(&db).unwrap();
    super::MIGRATIONS.to_version(&mut db, 1).unwrap();
    db.execute(
        "INSERT INTO workspace_meta (singleton, workspace_id, revision) VALUES (1, ?1, 0)",
        [Uuid::new_v4().to_string()],
    )
    .unwrap();
    db.execute("INSERT INTO device_settings VALUES (1, 'light')", [])
        .unwrap();
    let pages: i64 = db.query_row("PRAGMA page_count", [], |r| r.get(0)).unwrap();
    db.pragma_update(None, "max_page_count", pages).unwrap();
    assert_eq!(
        super::upgrade_workspace(root.path(), &mut db),
        Err(Error::UpgradeFailed)
    );
    assert_eq!(super::validate::database(&db, false).unwrap(), 1);
    drop(db);
    let reopened = Store::open(root.path()).unwrap();
    assert_eq!(
        super::validate::database(&reopened.db, false).unwrap(),
        super::STEPS.len()
    );
    assert_eq!(
        reopened.home().unwrap().appearance,
        crate::domain::Appearance::Light
    );
}

#[test]
fn full_database_rolls_back_restore_and_allows_the_same_preview_to_retry() {
    let _guard = INTERRUPTION_TEST.lock().unwrap();
    let tmp = tempdir().unwrap();
    let file = tmp.path().join("large.agility");
    let live = tmp.path().join("target");
    let mut source = Store::open(&tmp.path().join("source")).unwrap();
    project(&mut source, "Incoming", "large".repeat(30_000));
    source.create_backup(&file).unwrap();

    let mut store = Store::open(&live).unwrap();
    project(&mut store, "Original", String::new());
    let before = store.home().unwrap();
    let token = store.preview_restore(&file).unwrap().token;
    let pages: i64 = store
        .db
        .query_row("PRAGMA page_count", [], |r| r.get(0))
        .unwrap();
    store
        .db
        .pragma_update(None, "max_page_count", pages)
        .unwrap();
    assert_eq!(store.apply_restore(token).unwrap_err(), Error::Full);
    let unchanged = store.home().unwrap();
    assert_eq!(before.projects, unchanged.projects);
    assert_eq!(before.version, unchanged.version);
    store
        .db
        .pragma_update(None, "max_page_count", pages + 500)
        .unwrap();
    let result = store.apply_restore(token).unwrap();
    assert_eq!(source.home().unwrap().projects, result.projects);
    drop(store);
    let mut reopened = Store::open(&live).unwrap();
    let prior = reopened.list_recovery().unwrap()[0].id;
    let token = reopened.preview_recovery(prior).unwrap().token;
    assert_eq!(
        reopened.apply_restore(token).unwrap().projects,
        before.projects
    );
}
