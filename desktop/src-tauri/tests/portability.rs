//! With no environment variables this is a local round trip. CI generates
//! synthetic backups on separate native runners and swaps them between OSes.
mod common;

use agility::{
    domain::{
        Appearance, Assessment, CheckStatus, Error, Fields, Filters, Finish, GoalOutcome, Home,
        NoteChange, Priority, ProjectInput, Review, Selection, SprintAction, Stage::*, TaskAction,
        ViewOrder,
    },
    storage::Store,
};
use common::*;
use rusqlite::{Connection, OpenFlags};
use serde_json::{Value, json};
use std::{
    env::{self, consts::OS},
    fs,
    path::Path,
};
use tempfile::tempdir;

const FILE: &str = "transfer.agility";
const RECEIPT: &str = "receipt.json";

fn log_session(store: &mut Store, home: &Home, note: &str) -> Home {
    let project = &home.projects[0];
    store
        .sprint_action(
            change(&home.version),
            SprintAction::LogSession {
                project_id: project.id.parse().unwrap(),
                id: project.sprints[0].id.parse().unwrap(),
                note: note.into(),
            },
        )
        .unwrap()
}

fn save_note(next: &str) -> Finish {
    Finish::Save {
        note: NoteChange::Replace {
            fields: Fields {
                last_result: "Saved search\nİstanbul · 東京".into(),
                next_action: next.into(),
                reference: r"Z:\unavailable\notes.md:117".into(),
            },
        },
        pause: true,
    }
}

fn populate(store: &mut Store) {
    store.set_appearance(Appearance::Dark).unwrap();
    let old = project(store, "Bookmarks");
    let first = add(store, old, "Import");
    add(store, old, "Review");
    commit(store, movement(first, InProgress, None, None));
    let paused = finish(store, first, save_note("Review bookmarks"));
    let draft = store
        .sprint_action(
            change(&paused.version),
            SprintAction::Save {
                project_id: old,
                id: None,
                goal: "Keep bookmarks portable".into(),
                review: Review::Sessions { count: 3 },
                items: vec![Selection {
                    task_id: first,
                    optional: false,
                }],
                start: false,
            },
        )
        .unwrap();
    store
        .set_project_archived(change(&draft.version), old, true)
        .unwrap();

    let current = project(store, "Agilité 🪁");
    let a = add(store, current, "Keyboard access");
    let b = add(store, current, "Readable status");
    let active = add(store, current, "Test recovery");
    let archived = add(store, current, "Old draft");
    let done = add(store, current, "Set up database");
    commit(store, movement(a, Ready, None, None));
    commit(store, movement(b, Ready, Some(a), None));
    let key = uuid::Uuid::new_v4();
    let mut columns = agility::domain::default_columns();
    columns[3].name = "Verification".into();
    columns.insert(
        2,
        agility::domain::BoardColumn {
            id: key.to_string(),
            stage: Ready,
            name: "Pick next".into(),
            limit: Some(1),
        },
    );
    commit(
        store,
        TaskAction::ConfigureBoard {
            project_id: current,
            columns,
            proceed_limit: false,
        },
    );
    let mut target = movement(b, Ready, None, None);
    if let TaskAction::Move { column_id, .. } = &mut target {
        *column_id = Some(key);
    }
    commit(store, target);
    let mut details = input("Keyboard access");
    details.plan = agility::domain::Plan {
        level: agility::domain::Level::Subtask,
        parent_id: Some(b),
        estimate_minutes: Some(95),
        criteria: vec![agility::domain::Criterion {
            description: "No keyboard trap".into(),
            met: true,
        }],
    };
    details.priority = Priority::High;
    details.labels = vec!["Keyboard".into(), "À vérifier".into()];
    commit(
        store,
        TaskAction::SaveView {
            id: None,
            name: "Open checks".into(),
            filters: Filters {
                availability: Some(agility::domain::Availability::Blocked),
                query: "access".into(),
                project_id: Some(current),
                status: "open".into(),
                kind: None,
                priority: Some(Priority::High),
                label: Some("À vérifier".into()),
                sort: ViewOrder::Priority,
            },
        },
    );
    commit(store, TaskAction::Edit { id: a, details });
    commit(
        store,
        TaskAction::SetLinks {
            id: a,
            links: agility::domain::Links {
                depends_on: vec![b, done],
                reason: "Waiting on review".into(),
                unblock: "Check the next device".into(),
            },
        },
    );
    commit(
        store,
        TaskAction::Archive {
            proceed_limit: false,
            id: archived,
            archived: true,
        },
    );
    let prior = store
        .sprint_action(
            change(&store.home().unwrap().version),
            SprintAction::Save {
                project_id: current,
                id: None,
                goal: "Set up local storage".into(),
                review: Review::Date {
                    date: "2028-02-29".into(),
                },
                items: vec![
                    Selection {
                        task_id: done,
                        optional: false,
                    },
                    Selection {
                        task_id: a,
                        optional: true,
                    },
                ],
                start: true,
            },
        )
        .unwrap();
    let completed = commit(store, movement(done, Done, None, None));
    let completed = log_session(store, &completed, "Verified storage on disk");
    store
        .sprint_action(
            change(&completed.version),
            SprintAction::Review {
                project_id: current,
                id: prior.projects[0].sprints[0].id.parse().unwrap(),
                assessment: Assessment {
                    outcome: Some(GoalOutcome::Partial),
                    result: "Data persists.\nKeyboard work remains.".into(),
                    improvement: "Try the full workflow earlier".into(),
                },
                end: true,
            },
        )
        .unwrap();
    store
        .save_project(
            change(&store.home().unwrap().version),
            ProjectInput {
                id: Some(current),
                name: "Agilité 🪁".into(),
                goal: "Ship".into(),
                definition: Some(vec!["Check keyboard".into(), "Vérifier 東京".into()]),
            },
        )
        .unwrap();
    let started = commit(store, movement(active, Testing, None, None));
    let checks = &started.projects[0]
        .tasks
        .iter()
        .find(|t| t.stage == Testing)
        .unwrap()
        .checks;
    for (i, status) in [CheckStatus::Passed, CheckStatus::Skipped]
        .into_iter()
        .enumerate()
    {
        commit(
            store,
            TaskAction::SetCheck {
                id: active,
                check_id: checks[i].id.parse().unwrap(),
                status,
            },
        );
    }
    commit(
        store,
        TaskAction::SaveCheck {
            id: active,
            check_id: None,
            label: "Restore offline".into(),
        },
    );
    let home = finish(store, active, save_note("Check the archived project"));
    let home = store
        .sprint_action(
            change(&home.version),
            SprintAction::Save {
                project_id: current,
                id: None,
                goal: "Vérifier la récupération · 東京".into(),
                review: Review::Goal {},
                items: vec![
                    Selection {
                        task_id: active,
                        optional: false,
                    },
                    Selection {
                        task_id: a,
                        optional: true,
                    },
                ],
                start: true,
            },
        )
        .unwrap();
    let home = log_session(store, &home, "Essai de reprise\n東京");
    let home = log_session(store, &home, "");
    store
        .sprint_action(
            change(&home.version),
            SprintAction::Review {
                project_id: current,
                id: home.projects[0].sprints[0].id.parse().unwrap(),
                assessment: Assessment {
                    outcome: None,
                    result: "Reprise vérifiée · 東京".into(),
                    improvement: "".into(),
                },
                end: false,
            },
        )
        .unwrap();
    use agility::domain::{Milestone, ReleasePlan, RoadmapAction, VersionTask};
    let home = commit(
        store,
        TaskAction::Roadmap {
            project_id: current,
            action: RoadmapAction::Save {
                id: None,
                plan: ReleasePlan {
                    name: "Preview".into(),
                    target: Some("2028-02-29".into()),
                    goals: vec!["Reprise".into(), "東京".into()],
                    milestones: vec![Milestone {
                        name: "Storage".into(),
                        done: true,
                    }],
                    scope: vec![
                        VersionTask {
                            task_id: active,
                            required: true,
                        },
                        VersionTask {
                            task_id: a,
                            required: false,
                        },
                    ],
                },
            },
        },
    );
    use agility::domain::{ReleaseCheck, ReleaseReview, ReleaseStatus};
    let mut plan = home.projects[0].versions[0].plan.clone();
    plan.name = "Foundation".into();
    plan.scope = vec![VersionTask {
        task_id: done,
        required: true,
    }];
    let planned = commit(
        store,
        TaskAction::Roadmap {
            project_id: current,
            action: RoadmapAction::Save { id: None, plan },
        },
    );
    let home = commit(
        store,
        TaskAction::Roadmap {
            project_id: current,
            action: RoadmapAction::Review {
                id: planned.projects[0].versions[1].id,
                review: ReleaseReview {
                    date: "2026-11-20".into(),
                    summary: "Base de données".into(),
                    risks: "Test Windows".into(),
                    omitted: vec![],
                    checks: vec![ReleaseCheck {
                        label: "Linux".into(),
                        status: ReleaseStatus::Passed,
                    }],
                },
                ship: true,
                acknowledge: true,
            },
        },
    );
    let original = home.projects[0].versions[1]
        .release
        .shipment
        .as_ref()
        .unwrap();
    assert_eq!(original.changes.len(), 1);
    use agility::domain::{EntryInput, JournalAction, JournalKind};
    let home = commit(
        store,
        TaskAction::Journal {
            project_id: current,
            action: JournalAction::Save {
                id: None,
                entry: EntryInput {
                    category: JournalKind::Decision,
                    title: "Choix du format".into(),
                    body: "Lire les notes\n保存".into(),
                    task_id: Some(active),
                },
            },
        },
    );
    // Transfer a durable branch reference after disconnecting the local checkout.
    let repo = tempdir().unwrap();
    assert!(
        std::process::Command::new("git")
            .current_dir(repo.path())
            .args(["init", "-q", "--initial-branch=main"])
            .status()
            .unwrap()
            .success()
    );
    let folder = agility::repository::LocalRepository::select(repo.path()).unwrap();
    store
        .set_repository(change(&home.version), current, Some(folder))
        .unwrap();
    let linked = commit(
        store,
        TaskAction::GitLink {
            project_id: current,
            link: agility::domain::GitLink {
                task_id: active,
                kind: agility::domain::GitKind::Branch,
                reference: "main".into(),
            },
            linked: true,
        },
    );
    let home = store
        .set_repository(change(&linked.version), current, None)
        .unwrap();
    assert!(
        home.projects[0]
            .cycles
            .iter()
            .any(|c| c.completed_at.is_some())
    );
    assert!(
        home.projects[0]
            .cycles
            .iter()
            .any(|c| c.started_at.is_some() && c.completed_at.is_none())
    );
    use agility::domain::{ExperimentOutcome, Reflection, RetroAction};
    let closed = home.projects[0].sprints[1].id.parse().unwrap();
    commit(
        store,
        TaskAction::Retro {
            project_id: current,
            action: RetroAction::Save {
                id: None,
                finish: true,
                reflection: Reflection {
                    sprint_id: Some(closed),
                    outcome: Some(ExperimentOutcome::Helped),
                    worked: "Keyboard workflow".into(),
                    friction: "".into(),
                    improvement: "Check upgrades early".into(),
                },
            },
        },
    );
    let home = commit(
        store,
        TaskAction::Retro {
            project_id: current,
            action: RetroAction::Save {
                id: None,
                finish: false,
                reflection: Reflection {
                    sprint_id: None,
                    outcome: None,
                    worked: "Nouvel essai".into(),
                    friction: "".into(),
                    improvement: "".into(),
                },
            },
        },
    );
    assert_eq!(home.projects[0].sprints.len(), 2);
    assert_eq!(home.projects[0].open_count, 3);
    assert_eq!(home.resume_id, Some(active.to_string()));
}

// Compare the public view and persistence-only fields such as creation and
// archive dates. Read expectations from the live source, never from the export.
fn contents(root: &Path, home: &Home) -> Value {
    let db = Connection::open_with_flags(
        root.join("workspace.sqlite3"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .unwrap();
    let rows = |sql: &str| {
        db.prepare(sql)
            .unwrap()
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, Option<i64>>(2)?,
                    row.get::<_, Option<i64>>(3)?,
                    row.get::<_, Option<i64>>(4)?,
                ))
            })
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    };
    let id: String = db
        .query_row("SELECT workspace_id FROM workspace_meta", [], |r| r.get(0))
        .unwrap();
    json!({
        "id":id, "views":home.views, "revision":home.version.revision, "projects":home.projects,
        "archived":home.archived_projects, "resume":home.resume_id,
        "projectDates":rows("SELECT id,created_at_ms,archived_at_ms,last_open_rev,next_task_no FROM projects ORDER BY id"),
        "taskDates":rows("SELECT id,created_at_ms,archived_at_ms,last_focus_rev,position FROM tasks ORDER BY id"),
    })
}

fn export(directory: &Path) {
    // Always construct the source in a fresh temporary directory. Only these
    // two files, both derived from the synthetic fixture, leave this runner.
    let source = tempdir().unwrap();
    let mut store = Store::open(source.path()).unwrap();
    populate(&mut store);
    let expected = contents(source.path(), &store.home().unwrap());
    let path = directory.join(FILE);
    store.create_backup(&path).unwrap();
    let preview = store.preview_restore(&path).unwrap();
    store.cancel_restore(preview.token);
    let receipt = json!({
        "os":OS, "sqlite":rusqlite::version(), "commit":env::var("GITHUB_SHA").ok(),
        "capturedAt":preview.captured_at, "expected":expected,
    });
    fs::write(
        directory.join(RECEIPT),
        serde_json::to_vec(&receipt).unwrap(),
    )
    .unwrap();
    println!(
        "Exported synthetic Agility workspace on {OS} with SQLite {}",
        rusqlite::version()
    );
}

fn import(directory: &Path, from: &str) {
    let incoming = directory.join(FILE);
    let receipt: Value =
        serde_json::from_slice(&fs::read(directory.join(RECEIPT)).unwrap()).unwrap();
    assert_eq!(receipt["os"], from);
    assert_eq!(receipt["commit"], json!(env::var("GITHUB_SHA").ok()));
    let target = tempdir().unwrap();
    let root = target.path();
    let mut store = Store::open(root).unwrap();
    store.set_appearance(Appearance::Light).unwrap();
    let previous = project(&mut store, "Other workspace");
    let keep = add(&mut store, previous, "Keep this card");
    let before = store
        .sprint_action(
            change(&store.home().unwrap().version),
            SprintAction::Save {
                project_id: previous,
                id: None,
                goal: "Preserve this plan on undo".into(),
                review: Review::Date {
                    date: "2032-02-29".into(),
                },
                items: vec![Selection {
                    task_id: keep,
                    optional: false,
                }],
                start: true,
            },
        )
        .unwrap();
    let before = log_session(&mut store, &before, "Keep this session on undo");
    let before = store
        .sprint_action(
            change(&before.version),
            SprintAction::Review {
                project_id: previous,
                id: before.projects[0].sprints[0].id.parse().unwrap(),
                assessment: Assessment {
                    outcome: Some(GoalOutcome::Unmet),
                    result: "".into(),
                    improvement: "Keep this draft".into(),
                },
                end: false,
            },
        )
        .unwrap();
    let original = contents(root, &before);

    let preview = store.preview_restore(&incoming).unwrap();
    assert_eq!(preview.captured_at, receipt["capturedAt"].as_i64().unwrap());
    assert_eq!(preview.first_project.as_deref(), Some("Agilité 🪁"));
    assert_eq!((preview.sprints, preview.ended_sprints), (3, 1));
    assert_eq!(preview.work_sessions, 3);
    assert_eq!(preview.reviews, 2);
    assert_eq!(preview.review_drafts, 1);
    assert_eq!((preview.versions, preview.shipped), (2, 1));
    assert_eq!((preview.journal_entries, preview.git_links), (1, 1));
    assert_eq!(
        (preview.retrospectives, preview.retrospective_drafts),
        (2, 1)
    );
    assert_eq!(
        (
            preview.projects,
            preview.tasks,
            preview.archived_projects,
            preview.archived_tasks
        ),
        (2, 7, 1, 1)
    );
    store.cancel_restore(preview.token);
    assert_eq!(
        store.apply_restore(preview.token).unwrap_err(),
        Error::StaleWorkspace
    );
    let bytes = fs::read(&incoming).unwrap();
    let damaged = root.join("damaged.agility");
    fs::write(&damaged, &bytes[..bytes.len() / 2]).unwrap();
    assert_eq!(
        store.preview_restore(&damaged).unwrap_err(),
        Error::InvalidBackup
    );
    assert_eq!(contents(root, &store.home().unwrap()), original);
    assert!(store.list_recovery().unwrap().is_empty());

    let token = store.preview_restore(&incoming).unwrap().token;
    let restored = store.apply_restore(token).unwrap();
    assert_ne!(restored.version.session, before.version.session);
    assert_eq!(restored.appearance, Appearance::Light);
    assert_eq!(restored.focus_id, None);
    assert_eq!(contents(root, &restored), receipt["expected"]);
    drop(store);
    let mut store = Store::open(root).unwrap();
    assert_eq!(contents(root, &store.home().unwrap()), receipt["expected"]);
    let history = store.list_recovery().unwrap();
    assert_eq!(history.len(), 1);
    let previous = store.preview_recovery(history[0].id).unwrap();
    assert_eq!((previous.sprints, previous.ended_sprints), (1, 0));
    assert_eq!(previous.work_sessions, 1);
    assert_eq!(previous.reviews, 1);
    assert_eq!(previous.review_drafts, 1);
    let recovered = store.apply_restore(previous.token).unwrap();
    assert_eq!(contents(root, &recovered), original);
    assert_eq!(recovered.appearance, Appearance::Light);
    assert_eq!(fs::read(&incoming).unwrap(), bytes);
    println!(
        "Verified Agility transfer {from} -> {OS}, SQLite {} -> {}, including cancel, damage, restart and undo",
        receipt["sqlite"],
        rusqlite::version()
    );
}

#[test]
fn portable_workspace() {
    match (
        env::var_os("AGILITY_EXPORT_DIR"),
        env::var_os("AGILITY_IMPORT_DIR"),
    ) {
        (Some(dir), None) => {
            fs::create_dir(&dir).unwrap();
            export(Path::new(&dir));
        }
        (None, Some(dir)) => {
            let from = env::var("AGILITY_FROM").unwrap();
            assert_ne!(from, OS);
            import(Path::new(&dir), &from);
        }
        (None, None) => {
            let dir = tempdir().unwrap();
            export(dir.path());
            import(dir.path(), OS);
        }
        _ => panic!("Use one transfer direction at a time"),
    }
}
