#[allow(dead_code)]
mod common;

use agility::{
    domain::{Error, GitKind, GitLink, TaskAction},
    repository::LocalRepository,
    storage::Store,
};
use common::*;
use rusqlite::Connection;
use std::{fs, path::Path, process::Command};
use tempfile::tempdir;
use uuid::Uuid;

fn git(path: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(path)
        .env(
            "GIT_CONFIG_GLOBAL",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
        )
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .args([
            "-c",
            "user.name=Fixture",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
        ])
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim().into()
}
fn repository(path: &Path) {
    fs::create_dir_all(path).unwrap();
    git(path, &["init", "-q", "--initial-branch=main"]);
}
fn link(
    project_id: Uuid,
    task_id: Uuid,
    kind: GitKind,
    reference: &str,
    linked: bool,
) -> TaskAction {
    TaskAction::GitLink {
        project_id,
        link: GitLink {
            task_id,
            kind,
            reference: reference.into(),
        },
        linked,
    }
}
fn connect(store: &mut Store, project: Uuid, root: &Path) {
    let repo = LocalRepository::select(root).unwrap();
    let version = store.home().unwrap().version;
    store
        .set_repository(change(&version), project, Some(repo))
        .unwrap();
}

#[test]
fn local_reads_follow_the_linked_branch_without_checking_it_out_and_survive_a_move() {
    let tmp = tempdir().unwrap();
    let dir = tmp.path().join("unrelated path & spaces");
    repository(&dir);
    let live = tmp.path().join("workspace");
    let mut store = Store::open(&live).unwrap();
    let p = project(&mut store, "Agility");
    let t = add(&mut store, p, "Local");
    connect(&mut store, p, &dir);
    assert!(
        store
            .history_request(p, None, None)
            .unwrap()
            .read()
            .unwrap()
            .commits
            .is_empty()
    );
    git(&dir, &["commit", "--allow-empty", "-qm", "Baseline"]);
    git(&dir, &["checkout", "-qb", "topic/AG-1"]);
    git(
        &dir,
        &[
            "commit",
            "--allow-empty",
            "-qm",
            "AG-1 · Read local history",
        ],
    );
    let sha = git(&dir, &["rev-parse", "HEAD"]);
    git(&dir, &["checkout", "-q", "main"]);
    fs::write(dir.join("in progress.txt"), "private edits").unwrap();
    let before = git(&dir, &["status", "--porcelain"]);
    let main = store
        .history_request(p, None, None)
        .unwrap()
        .read()
        .unwrap();
    assert_eq!(main.current.as_deref(), Some("main"));
    assert_eq!(main.commits.len(), 1);
    assert_eq!(main.branches, vec!["main", "topic/AG-1"]);
    let selected = store
        .history_request(p, Some("topic/AG-1".into()), None)
        .unwrap()
        .read()
        .unwrap();
    assert_eq!(selected.commits[0].id, sha);
    assert_eq!(selected.commits[0].subject, "AG-1 · Read local history");
    assert!(matches!(
        store
            .history_request(p, Some("--all".into()), None)
            .unwrap()
            .read(),
        Err(Error::MissingBranch)
    ));
    commit(&mut store, link(p, t, GitKind::Branch, "topic/AG-1", true));
    let home = commit(&mut store, link(p, t, GitKind::Commit, &sha, true));
    assert_eq!(
        store
            .history_request(p, None, Some(t))
            .unwrap()
            .read()
            .unwrap(),
        selected
    );
    assert_eq!(git(&dir, &["branch", "--show-current"]), "main");
    assert_eq!(git(&dir, &["status", "--porcelain"]), before);
    drop(store);
    let moved = tmp.path().join("moved");
    fs::rename(dir, &moved).unwrap();
    let mut store = Store::open(&live).unwrap();
    assert_eq!(store.home().unwrap().projects, home.projects);
    assert_eq!(
        store
            .history_request(p, None, None)
            .unwrap()
            .read()
            .unwrap_err(),
        Error::InvalidRepository
    );
    add(&mut store, p, "Still usable");
    connect(&mut store, p, &moved);
    let again = store
        .history_request(p, None, Some(t))
        .unwrap()
        .read()
        .unwrap();
    assert_eq!(again.commits, selected.commits);
    git(&moved, &["checkout", "-q", "--detach"]);
    let detached = store
        .history_request(p, None, None)
        .unwrap()
        .read()
        .unwrap();
    assert_eq!(detached.current, None);
    assert_eq!(detached.commits.len(), 1);
}

#[test]
fn restore_carries_references_but_never_authorizes_a_local_folder() {
    let tmp = tempdir().unwrap();
    let folder = tmp.path().join("private-folder-marker");
    repository(&folder);
    git(
        &folder,
        &["commit", "--allow-empty", "-qm", "private-subject-marker"],
    );
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    let a = add(&mut store, p, "Read");
    connect(&mut store, p, &folder);
    let home = commit(&mut store, link(p, a, GitKind::Branch, "main", true));
    let path = tmp.path().join("local.agility");
    store.create_backup(&path).unwrap();
    let bytes = fs::read(&path).unwrap();
    for marker in ["private-folder-marker", "private-subject-marker"] {
        assert!(!bytes.windows(marker.len()).any(|s| s == marker.as_bytes()));
    }
    let token = store.preview_restore(&path).unwrap().token;
    let restored = store.apply_restore(token).unwrap();
    assert!(!restored.projects[0].git.connected);
    assert_eq!(restored.projects[0].git.links, home.projects[0].git.links);
    assert!(store.history_request(p, None, None).is_err());
    let mut second = Store::open(&tmp.path().join("target")).unwrap();
    let token = second.preview_restore(&path).unwrap().token;
    assert_eq!(
        second.apply_restore(token).unwrap().projects,
        restored.projects
    );
    let detached = commit(&mut second, link(p, a, GitKind::Branch, "main", false));
    assert!(detached.projects[0].git.links.is_empty());
    let db = Connection::open(&path).unwrap();
    db.execute(
        "INSERT INTO local_repositories VALUES (?1,?2)",
        [p.to_string(), folder.to_string_lossy().into_owned()],
    )
    .unwrap();
    drop(db);
    assert_eq!(
        store.preview_restore(&path).unwrap_err(),
        Error::InvalidBackup
    );
}

#[test]
fn invalid_references_wrong_projects_and_missing_repositories_leave_data_intact() {
    let tmp = tempdir().unwrap();
    let path = tmp.path().join("repo");
    repository(&path);
    let nested = path.join("subfolder");
    fs::create_dir(&nested).unwrap();
    assert_eq!(
        LocalRepository::select(&nested).unwrap_err(),
        Error::InvalidRepository
    );
    let mut store = Store::open(&tmp.path().join("live")).unwrap();
    let p = project(&mut store, "Agility");
    let task = add(&mut store, p, "Local");
    let other = project(&mut store, "Other");
    let b = add(&mut store, other, "Foreign");
    assert_eq!(
        store
            .task_action(
                change(&store.home().unwrap().version),
                link(p, task, GitKind::Branch, "main", true)
            )
            .unwrap_err(),
        Error::InvalidRepository
    );
    connect(&mut store, p, &path);
    let before = store.home().unwrap();
    for (kind, name) in [
        (GitKind::Commit, "HEAD"),
        (GitKind::Commit, "abc"),
        (GitKind::Branch, "--format"),
        (GitKind::Branch, "foo..bar"),
        (GitKind::Branch, "bad/ref.lock"),
        (GitKind::Branch, "a\nb"),
    ] {
        assert_eq!(
            store
                .task_action(change(&before.version), link(p, task, kind, name, true))
                .unwrap_err(),
            Error::InvalidGitLink
        );
    }
    assert_eq!(
        store
            .task_action(
                change(&before.version),
                link(p, b, GitKind::Branch, "main", true)
            )
            .unwrap_err(),
        Error::InvalidTask
    );
    assert_eq!(store.home().unwrap().projects, before.projects);
    let disconnected = store
        .set_repository(change(&before.version), p, None)
        .unwrap();
    assert!(!disconnected.projects[1].git.connected);
}
