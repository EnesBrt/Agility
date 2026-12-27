use rusqlite::Connection;
use uuid::Uuid;

use super::MIGRATIONS;
use crate::domain::{Error, Result};

const APPLICATION_ID: i64 = 0x41474C59;
const VERSION: i64 = 1;

fn schema(db: &Connection) -> rusqlite::Result<Vec<(String, String, String, String)>> {
    db.prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_schema
         WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name",
    )?
    .query_map([], |row| {
        let sql: String = row.get(3)?;
        Ok((
            row.get(0)?,
            row.get(1)?,
            row.get(2)?,
            sql.replace("\r\n", "\n"),
        ))
    })?
    .collect()
}

fn valid_id(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|uuid| uuid.to_string() == id)
}

fn verify(condition: bool) -> Result<()> {
    condition.then_some(()).ok_or(Error::InvalidWorkspace)
}

/// Compare definitions with our embedded schema. Never execute definitions from a backup.
pub(super) fn database(db: &Connection, portable: bool) -> Result<()> {
    let app: i64 = db.query_row("PRAGMA application_id", [], |row| row.get(0))?;
    verify(app == APPLICATION_ID)?;
    let version: i64 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version > VERSION {
        return Err(Error::NewerVersion);
    }
    verify(version == VERSION)?;
    let mut reference = Connection::open_in_memory()?;
    MIGRATIONS
        .to_latest(&mut reference)
        .map_err(|_| Error::Storage)?;
    verify(schema(db)? == schema(&reference)?)?;
    let integrity: String = db.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0))?;
    verify(integrity == "ok" && !db.prepare("PRAGMA foreign_key_check")?.exists([])?)?;

    verify(
        db.query_row("SELECT count(*) FROM workspace_meta", [], |r| {
            r.get::<_, i64>(0)
        })? == 1,
    )?;
    let (id, revision, last, capture): (String, i64, Option<String>, Option<i64>) = db.query_row(
        "SELECT workspace_id, revision, last_write_id, snapshot_at_ms FROM workspace_meta",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    verify(valid_id(&id) && revision < i64::MAX && last.as_deref().is_none_or(valid_id))?;
    let settings: i64 = db.query_row("SELECT count(*) FROM device_settings", [], |r| r.get(0))?;
    if portable {
        verify(
            capture.is_some_and(|t| (1..=253_402_300_799_999).contains(&t))
                && last.is_none()
                && settings == 0
                && !db.prepare("SELECT 1 FROM note_drafts")?.exists([])?,
        )?;
    } else {
        verify(capture.is_none() && settings == 1)?;
    }
    verify(
        !db.prepare(
            "SELECT 1 FROM projects p WHERE p.last_open_rev > ?1
         OR p.next_task_no <= (SELECT coalesce(max(number),0) FROM tasks WHERE project_id = p.id)
         UNION ALL SELECT 1 FROM tasks WHERE last_focus_rev > ?1
         UNION ALL SELECT 1 FROM tasks WHERE archived_at_ms IS NULL
             GROUP BY project_id, stage HAVING min(position) <> 0 OR max(position) <> count(*) - 1",
        )?
        .exists([revision])?,
    )?;

    let mut records =
        db.prepare("SELECT id, name FROM projects UNION ALL SELECT id, title FROM tasks")?;
    let mut rows = records.query([])?;
    while let Some(r) = rows.next()? {
        let id: String = r.get(0)?;
        let name: String = r.get(1)?;
        verify(valid_id(&id) && !name.trim().is_empty() && !name.contains(['\0', '\r', '\n']))?;
    }
    let mut notes = db.prepare("SELECT last_result, next_action, reference FROM resume_notes")?;
    let mut rows = notes.query([])?;
    while let Some(r) = rows.next()? {
        let fields: [String; 3] = [r.get(0)?, r.get(1)?, r.get(2)?];
        verify(fields.iter().any(|field| !field.trim().is_empty()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migration_is_valid() {
        MIGRATIONS.validate().unwrap();
    }
}
