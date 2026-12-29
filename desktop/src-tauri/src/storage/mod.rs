mod backup;
mod checks;
mod cycles;
mod dependencies;
mod git;
#[cfg(test)]
mod interruptions;
mod journal;
mod notes;
mod planning;
mod read;
mod releases;
mod retrospectives;
mod roadmap;
mod search;
mod sprints;
mod tasks;
mod validate;
mod workflow;

use std::collections::HashSet;
use std::fs::{self, File, TryLockError};
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, TransactionBehavior, config::DbConfig, params};
use rusqlite_migration::{M, Migrations};
use tempfile::NamedTempFile;
use uuid::Uuid;

use crate::domain::{
    Appearance, Change, Edit, Error, Home, ProjectInput, Result, Version, now_ms, project_code,
};

static STEPS: &[M<'static>] = &[
    M::up(include_str!("../../migrations/001_workspace.sql")),
    M::up(include_str!("../../migrations/002_checklists.sql")),
    M::up(include_str!("../../migrations/003_sprints.sql")),
    M::up(include_str!("../../migrations/004_work_sessions.sql")),
    M::up(include_str!("../../migrations/005_sprint_reviews.sql")),
    M::up(include_str!("../../migrations/006_search.sql")),
    M::up(include_str!("../../migrations/007_planning.sql")),
    M::up(include_str!("../../migrations/008_dependencies.sql")),
    M::up(include_str!("../../migrations/009_workflows.sql")),
    M::up(include_str!("../../migrations/010_roadmap.sql")),
    M::up(include_str!("../../migrations/011_releases.sql")),
    M::up(include_str!("../../migrations/012_journal.sql")),
    M::up(include_str!("../../migrations/013_git.sql")),
    M::up(include_str!("../../migrations/014_cycles.sql")),
    M::up(include_str!("../../migrations/015_retrospectives.sql")),
];

const MIGRATIONS: Migrations<'static> = Migrations::from_slice(STEPS);

const LIVE: &str = "workspace.sqlite3";
const MARKER: &str = "initialized";
const RECOVERY: &str = "recovery";

// Session-only state is staged alongside database changes. It is published
// only after commit and is never restored from a backup or inferred on launch.
#[derive(Clone, Copy, Default)]
struct Activity {
    focus: Option<Uuid>,
    editor: Option<Edit>,
    dismissed: Option<Uuid>,
}

/// Exactly one worker owns this connection and its lifetime lock.
pub struct Store {
    db: Connection,
    root: PathBuf,
    session: Uuid,
    activity: Activity,
    preview: Option<backup::Candidate>,
    missing: bool,
    completed_restore: Option<Uuid>,
    _lock: File,
}

fn configure(db: &Connection) -> Result<()> {
    db.busy_timeout(Duration::from_millis(500))?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_DEFENSIVE, true)?;
    db.set_db_config(DbConfig::SQLITE_DBCONFIG_TRUSTED_SCHEMA, false)?;
    db.pragma_update(None, "foreign_keys", true)?;
    if db.query_row("PRAGMA foreign_keys", [], |row| row.get::<_, i64>(0))? != 1 {
        return Err(Error::Storage);
    }
    Ok(())
}

fn write_settings(db: &Connection) -> Result<()> {
    let journal: String = db.query_row("PRAGMA journal_mode = DELETE", [], |r| r.get(0))?;
    db.pragma_update(None, "synchronous", "EXTRA")?;
    let sync: i64 = db.query_row("PRAGMA synchronous", [], |r| r.get(0))?;
    if journal != "delete" || sync != 3 {
        return Err(Error::Storage);
    }
    Ok(())
}

fn initialize(root: &Path, source: Option<&Connection>) -> Result<()> {
    // Never let SQLite match an orphan journal to a different workspace.
    if backup::has_sidecar(&root.join(LIVE))? {
        return Err(Error::InvalidWorkspace);
    }
    // Publish only the complete, validated database. Failed first runs can retry.
    let staging = NamedTempFile::new_in(root)?.into_temp_path();
    {
        let mut db = Connection::open(&staging)?;
        configure(&db)?;
        write_settings(&db)?;
        MIGRATIONS.to_latest(&mut db).map_err(|_| Error::Storage)?;
        let tx = db.transaction()?;
        tx.execute(
            "INSERT INTO workspace_meta (singleton, workspace_id, revision) VALUES (1, ?1, 0)",
            [Uuid::new_v4().to_string()],
        )?;
        tx.execute("INSERT INTO device_settings (singleton) VALUES (1)", [])?;
        if let Some(source) = source {
            backup::copy_rows(source, &tx)?;
        }
        tx.commit()?;
        validate::database(&db, false)?;
    }
    staging
        .persist_noclobber(root.join(LIVE))
        .map_err(|e| Error::from(e.error))?;
    Ok(())
}

fn upgrade(db: &mut Connection, portable: bool) -> Result<()> {
    MIGRATIONS.to_latest(db).map_err(|_| Error::UpgradeFailed)?;
    validate::database(db, portable)?;
    Ok(())
}

fn upgrade_workspace(root: &Path, db: &mut Connection) -> Result<()> {
    // Rehearse first and release the temporary space before saving the original.
    {
        let staging = NamedTempFile::new_in(root)?.into_temp_path();
        let mut copy = Connection::open(&staging)?;
        configure(&copy)?;
        backup::copy_database(db, &mut copy)?;
        upgrade(&mut copy, false)?;
    }

    // Preserve private rows (including unsaved drafts) outside portable history.
    let original = NamedTempFile::new_in(root)?.into_temp_path();
    {
        let mut copy = Connection::open(&original)?;
        configure(&copy)?;
        backup::copy_database(db, &mut copy)?;
        validate::database(&copy, false)?;
    }
    File::options().write(true).open(&original)?.sync_all()?;
    original
        .persist_noclobber(root.join(format!(
            "before-v{}-{}.sqlite3",
            STEPS.len(),
            Uuid::new_v4()
        )))
        .map_err(|e| Error::from(e.error))?;

    // The migration library applies the schema and version in one transaction.
    upgrade(db, false)
}

fn open_existing(root: &Path) -> Result<Connection> {
    let mut db = Connection::open_with_flags(root.join(LIVE), OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    configure(&db)?;
    let version = validate::database(&db, false)?;
    write_settings(&db)?;
    if version < STEPS.len() {
        upgrade_workspace(root, &mut db).map_err(|_| Error::UpgradeFailed)?;
    }
    let marker = root.join(MARKER);
    if !marker.try_exists()? {
        File::create_new(marker)?.sync_all()?;
    }
    Ok(db)
}

impl Store {
    pub fn open(root: &Path) -> Result<Self> {
        fs::create_dir_all(root)?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(root.join("workspace.lock"))?;
        lock.try_lock().map_err(|error| match error {
            TryLockError::WouldBlock => Error::Busy,
            TryLockError::Error(e) => Error::from(e),
        })?;
        let live = root.join(LIVE);
        let exists = live.try_exists()?;
        let missing =
            !exists && (root.join(MARKER).try_exists()? || root.join(RECOVERY).try_exists()?);
        let db = if missing {
            // Recovery mode has no live tables. Only inspecting, canceling or
            // explicitly restoring a verified file is permitted.
            Connection::open_in_memory()?
        } else {
            if !exists {
                initialize(root, None)?;
            }
            open_existing(root)?
        };
        Ok(Self {
            db,
            missing,
            session: Uuid::new_v4(),
            activity: Activity::default(),
            root: root.to_owned(),
            preview: None,
            completed_restore: None,
            _lock: lock,
        })
    }

    pub(crate) fn file_returned(&self) -> bool {
        self.missing && self.root.join(LIVE).exists()
    }

    fn require_live(&self) -> Result<()> {
        if self.missing {
            Err(Error::MissingWorkspace)
        } else {
            Ok(())
        }
    }

    pub fn home(&self) -> Result<Home> {
        self.require_live()?;
        let tx = self.db.unchecked_transaction()?;
        let appearance: String =
            tx.query_row("SELECT appearance FROM device_settings", [], |r| r.get(0))?;
        let version = self.version(&tx)?;
        let data = read::projects(&tx)?;
        let views = search::views(&tx)?;
        tx.commit()?;
        Ok(Home {
            views,
            projects: data.active,
            archived_projects: data.archived,
            resume_id: data.resume_id,
            focus_id: self.activity.focus.map(|id| id.to_string()),
            version,
            appearance: Appearance::parse(&appearance)?,
            // A permissions error in recovery history must not break everyday writes.
            has_recovery: self.root.join(RECOVERY).try_exists().unwrap_or(true),
        })
    }

    fn version(&self, db: &Connection) -> Result<Version> {
        if self.missing {
            return Ok(Version {
                session: self.session,
                revision: "0".to_string(),
            });
        }
        let revision: i64 =
            db.query_row("SELECT revision FROM workspace_meta", [], |r| r.get(0))?;
        Ok(Version {
            session: self.session,
            revision: revision.to_string(),
        })
    }

    fn change(
        &mut self,
        change: Change,
        apply: impl FnOnce(&Connection, i64) -> Result<()>,
    ) -> Result<Home> {
        self.mutate(change, |tx, next, _| {
            apply(tx, next)?;
            Ok(true)
        })?;
        self.home()
    }

    /// Returning false leaves the durable revision untouched (e.g. a no-op move).
    fn mutate(
        &mut self,
        change: Change,
        apply: impl FnOnce(&Connection, i64, &mut Activity) -> Result<bool>,
    ) -> Result<Version> {
        self.require_live()?;
        if change.version.session != self.session {
            return Err(Error::StaleWorkspace);
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (revision, last): (i64, Option<String>) = tx.query_row(
            "SELECT revision, last_write_id FROM workspace_meta",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let operation = change.operation_id.to_string();
        let expected = change
            .version
            .revision
            .parse::<i64>()
            .map_err(|_| Error::StaleWorkspace)?;
        if last.as_ref() == Some(&operation) && revision.checked_sub(1) == Some(expected) {
            // A committed reply can be lost. Re-read without running the operation twice.
            tx.rollback()?;
            return self.version(&self.db);
        }
        if revision != expected || last.as_ref() == Some(&operation) {
            return Err(Error::StaleWorkspace);
        }
        let next = revision
            .checked_add(1)
            .filter(|v| *v < i64::MAX)
            .ok_or(Error::Storage)?;
        let mut activity = self.activity;
        let changed = apply(&tx, next, &mut activity)?;
        if changed {
            tx.execute(
                "UPDATE workspace_meta SET revision = ?1, last_write_id = ?2",
                params![next, operation],
            )?;
        }
        tx.commit()?;
        self.activity = activity;
        if changed {
            self.preview = None;
            self.completed_restore = None;
        }
        Ok(Version {
            session: self.session,
            revision: if changed { next } else { revision }.to_string(),
        })
    }

    pub fn save_project(&mut self, change: Change, input: ProjectInput) -> Result<Home> {
        let input = input.normalize()?;
        self.change(change, |tx, next| {
            let id = input.id.unwrap_or_else(Uuid::new_v4);
            if input.id.is_some() {
                let count = tx.execute(
                    "UPDATE projects SET name = ?1, goal = ?2 WHERE id = ?3 AND archived_at_ms IS NULL",
                    params![input.name, input.goal, id.to_string()],
                )?;
                if count != 1 {
                    return Err(Error::StaleWorkspace);
                }
            } else {
                let taken = tx.prepare("SELECT code FROM projects")?
                    .query_map([], |r| r.get(0))?.collect::<rusqlite::Result<HashSet<String>>>()?;
                tx.execute(
                    "INSERT INTO projects (id, code, name, goal, last_open_rev, created_at_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id.to_string(), project_code(&input.name, &taken),
                            input.name, input.goal, next, now_ms()?],
                )?;
            }
            if let Some(labels) = input.definition {
                checks::set_definition(tx, id, &labels)?;
            }
            Ok(())
        })
    }

    pub fn open_project(&mut self, change: Change, id: Uuid) -> Result<Home> {
        self.change(change, |tx, next| {
            let count = tx.execute(
                "UPDATE projects SET last_open_rev = ?1 WHERE id = ?2 AND archived_at_ms IS NULL",
                params![next, id.to_string()],
            )?;
            if count != 1 {
                return Err(Error::StaleWorkspace);
            }
            Ok(())
        })
    }

    pub fn set_appearance(&mut self, appearance: Appearance) -> Result<Home> {
        self.require_live()?;
        self.db.execute(
            "UPDATE device_settings SET appearance = ?1",
            [appearance.value()],
        )?;
        self.home()
    }
}
