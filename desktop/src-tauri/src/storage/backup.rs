use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use rusqlite::{
    Connection, OpenFlags, TransactionBehavior,
    backup::{Backup, StepResult},
    limits::Limit,
    params_from_iter,
    types::Value,
};
use tempfile::{NamedTempFile, TempPath};
use uuid::Uuid;

use super::{RECOVERY, Store, configure, validate};
use crate::domain::{Error, Home, Preview, Result, Version, now_ms};

/// Bound private staging space for files chosen in the native dialog.
const MAX_BYTES: u64 = 512 * 1024 * 1024;

pub(super) struct Candidate {
    source: Connection,
    _private_copy: TempPath,
    token: Uuid,
    version: Version,
}

fn read_verified(path: &Path) -> Result<Connection> {
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    configure(&db)?;
    db.set_limit(Limit::SQLITE_LIMIT_LENGTH, 16 * 1024 * 1024)?;
    db.set_limit(Limit::SQLITE_LIMIT_ATTACHED, 0)?;
    validate::database(&db, true).map_err(|err| match err {
        Error::NewerVersion => err,
        _ => Error::InvalidBackup,
    })?;
    Ok(db)
}

fn stage_file(path: &Path) -> Result<TempPath> {
    let meta = fs::metadata(path)?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err(Error::InvalidBackup);
    }
    for suffix in ["-wal", "-journal"] {
        let mut sidecar = path.as_os_str().to_owned();
        sidecar.push(suffix);
        if Path::new(&sidecar).try_exists()? {
            return Err(Error::InvalidBackup);
        }
    }
    let mut staging = NamedTempFile::new()?;
    let written = io::copy(&mut File::open(path)?.take(MAX_BYTES + 1), &mut staging)?;
    if written != meta.len() {
        return Err(Error::InvalidBackup);
    }
    Ok(staging.into_temp_path())
}

fn count(db: &Connection, sql: &str) -> Result<i64> {
    Ok(db.query_row(sql, [], |r| r.get(0))?)
}

// Both table names and column counts come exclusively from our schema.
// Bind the typed SQLite values into the live database, never attach a selected file.
pub(super) fn copy_rows(source: &Connection, target: &Connection) -> Result<()> {
    target.execute_batch(
        "DELETE FROM note_drafts; DELETE FROM resume_notes; DELETE FROM tasks;
                          DELETE FROM projects; DELETE FROM workspace_meta;",
    )?;
    for (table, columns) in [
        ("workspace_meta", 5),
        ("projects", 8),
        ("tasks", 14),
        ("resume_notes", 5),
    ] {
        let mut read = source.prepare(&format!("SELECT * FROM {table}"))?;
        if read.column_count() != columns {
            return Err(Error::InvalidBackup);
        }
        let placeholders = vec!["?"; columns].join(", ");
        let mut write = target.prepare(&format!("INSERT INTO {table} VALUES ({placeholders})"))?;
        let mut rows = read.query([])?;
        while let Some(row) = rows.next()? {
            let values = (0..columns)
                .map(|i| row.get::<_, Value>(i))
                .collect::<rusqlite::Result<Vec<_>>>()?;
            write.execute(params_from_iter(values))?;
        }
    }
    target.execute(
        "UPDATE workspace_meta SET snapshot_at_ms = NULL, last_write_id = NULL",
        [],
    )?;
    Ok(())
}

impl Store {
    fn require_resolved_drafts(&self) -> Result<()> {
        if self.missing {
            return Ok(());
        }
        if self.db.prepare("SELECT 1 FROM note_drafts")?.exists([])? {
            return Err(Error::PendingDraft);
        }
        Ok(())
    }

    fn snapshot(&self, path: &Path) -> Result<()> {
        self.require_live()?;
        self.require_resolved_drafts()?;
        if path.try_exists()? {
            return Err(Error::BackupExists);
        }
        let directory = path.parent().ok_or(Error::Storage)?;
        let output = NamedTempFile::new_in(directory)?.into_temp_path();
        {
            // Keep unsanitized pages private. Only the compact, portable copy is published.
            let stage = NamedTempFile::new()?.into_temp_path();
            let mut db = Connection::open(&stage)?;
            configure(&db)?;
            if Backup::new(&self.db, &mut db)?.step(-1)? != StepResult::Done {
                return Err(Error::Busy);
            }
            let tx = db.transaction()?;
            tx.execute("DELETE FROM device_settings", [])?;
            tx.execute(
                "UPDATE workspace_meta SET snapshot_at_ms = ?1, last_write_id = NULL",
                [now_ms()?],
            )?;
            tx.commit()?;
            db.execute("VACUUM INTO ?1", [output.to_str().ok_or(Error::Storage)?])?;
        }
        if fs::metadata(&output)?.len() > MAX_BYTES {
            return Err(Error::InvalidBackup);
        }
        File::options().write(true).open(&output)?.sync_all()?;
        drop(read_verified(&output)?);
        output
            .persist_noclobber(path)
            .map_err(|e| Error::from(e.error))?;
        Ok(())
    }

    pub fn create_backup(&self, path: &Path) -> Result<()> {
        let parent = path.parent().ok_or(Error::Storage)?.canonicalize()?;
        if parent.starts_with(self.root.canonicalize()?) {
            return Err(Error::Storage);
        }
        self.snapshot(path)
    }

    pub fn preview_restore(&mut self, path: &Path) -> Result<Preview> {
        self.preview = None;
        self.require_resolved_drafts()?;
        let copy = stage_file(path)?;
        let source = read_verified(&copy)?;
        let token = Uuid::new_v4();
        let preview = Preview {
            token,
            captured_at: count(&source, "SELECT snapshot_at_ms FROM workspace_meta")?,
            projects: count(&source, "SELECT count(*) FROM projects")?,
            tasks: count(&source, "SELECT count(*) FROM tasks")?,
            archived_projects: count(
                &source,
                "SELECT count(*) FROM projects WHERE archived_at_ms IS NOT NULL",
            )?,
            archived_tasks: count(
                &source,
                "SELECT count(*) FROM tasks WHERE archived_at_ms IS NOT NULL",
            )?,
        };
        self.preview = Some(Candidate {
            source,
            _private_copy: copy,
            token,
            version: self.version(&self.db)?,
        });
        Ok(preview)
    }

    pub fn cancel_restore(&mut self, token: Uuid) {
        if self.preview.as_ref().is_some_and(|p| p.token == token) {
            self.preview = None;
        }
    }

    pub(super) fn latest_recovery(&self) -> Result<Option<PathBuf>> {
        let dir = self.root.join(RECOVERY);
        if !dir.try_exists()? {
            return Ok(None);
        }
        let mut latest = None;
        for file in fs::read_dir(dir)? {
            let file = file?;
            let path = file.path();
            if file.file_type()?.is_file() && path.extension().is_some_and(|ext| ext == "agility") {
                latest = latest.max(Some(path));
            }
        }
        Ok(latest)
    }

    pub fn preview_recovery(&mut self) -> Result<Preview> {
        let path = self.latest_recovery()?.ok_or(Error::InvalidBackup)?;
        self.preview_restore(&path)
    }

    pub fn apply_restore(&mut self, token: Uuid) -> Result<Home> {
        let pending = self.preview.as_ref().ok_or(Error::StaleWorkspace)?;
        if token != pending.token || pending.version != self.version(&self.db)? {
            return Err(Error::StaleWorkspace);
        }
        if self.missing {
            if self.root.join(super::LIVE).try_exists()? {
                return Err(Error::StaleWorkspace);
            }
            super::initialize(&self.root, Some(&pending.source))?;
            self.db = super::open_existing(&self.root)?;
            self.missing = false;
            self.preview = None;
            self.session = Uuid::new_v4();
            self.activity = Default::default();
            return self.home();
        }
        self.require_resolved_drafts()?;
        let dir = self.root.join(RECOVERY);
        fs::create_dir_all(&dir)?;
        let previous = self
            .latest_recovery()?
            .and_then(|path| {
                path.file_name()?
                    .to_str()?
                    .split('-')
                    .next()?
                    .parse::<i64>()
                    .ok()
            })
            .unwrap_or(0);
        let stamp = now_ms()?.max(previous.checked_add(1).ok_or(Error::Storage)?);
        self.snapshot(&dir.join(format!("{stamp:020}-{}.agility", Uuid::new_v4())))?;

        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        copy_rows(&pending.source, &tx)?;
        validate::database(&tx, false)?;
        tx.commit()?;
        self.preview = None;
        self.session = Uuid::new_v4();
        self.activity = Default::default();
        self.home()
    }
}
