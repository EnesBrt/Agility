use rusqlite::Connection;
use uuid::Uuid;

use super::{MIGRATIONS, STEPS};
use crate::domain::{
    Assessment, Error, Fields, GoalOutcome, Result, Review, check_label, session_note, sprint_goal,
};

const APPLICATION_ID: i64 = 0x41474C59;
// UTC millisecond timestamps through the end of year 9999.
pub(super) const MAX_TIME: i64 = 253_402_300_799_999;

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

pub(super) fn valid_id(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|uuid| uuid.to_string() == id)
}

fn verify(condition: bool) -> Result<()> {
    condition.then_some(()).ok_or(Error::InvalidWorkspace)
}

/// Compare definitions with our embedded schema. Never execute definitions from a backup.
pub(super) fn database(db: &Connection, portable: bool) -> Result<usize> {
    let app: i64 = db.query_row("PRAGMA application_id", [], |row| row.get(0))?;
    verify(app == APPLICATION_ID)?;
    let version: i64 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let version = usize::try_from(version).map_err(|_| Error::InvalidWorkspace)?;
    if version > STEPS.len() {
        return Err(Error::NewerVersion);
    }
    verify(version > 0)?;
    let mut reference = Connection::open_in_memory()?;
    MIGRATIONS
        .to_version(&mut reference, version)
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
            capture.is_some_and(|t| (1..=MAX_TIME).contains(&t))
                && last.is_none()
                && settings == 0
                && !db.prepare("SELECT 1 FROM note_drafts")?.exists([])?,
        )?;
    } else {
        verify(capture.is_none() && settings == 1)?;
    }
    verify(
        !db.prepare(
            "SELECT 1 FROM projects p WHERE p.last_open_rev > ?1 OR p.next_task_no = 9223372036854775807
         OR p.next_task_no <= (SELECT coalesce(max(number),0) FROM tasks WHERE project_id = p.id)
         UNION ALL SELECT 1 FROM tasks WHERE last_focus_rev > ?1
         UNION ALL SELECT 1 FROM tasks WHERE archived_at_ms IS NULL
             GROUP BY project_id, stage HAVING min(position) <> 0 OR max(position) <> count(*) - 1",
        )?
        .exists([revision])?,
    )?;

    // Wall clocks can move backwards. Validate each date on its own.
    verify(
        !db.prepare(
            "SELECT 1 FROM projects WHERE created_at_ms NOT BETWEEN 1 AND ?1
                OR archived_at_ms NOT BETWEEN 1 AND ?1
             UNION ALL SELECT 1 FROM tasks WHERE created_at_ms NOT BETWEEN 1 AND ?1
                OR archived_at_ms NOT BETWEEN 1 AND ?1 OR last_focus_at_ms NOT BETWEEN 1 AND ?1
                OR paused_at_ms NOT BETWEEN 1 AND ?1
             UNION ALL SELECT 1 FROM resume_notes WHERE saved_at_ms NOT BETWEEN 1 AND ?1
             UNION ALL SELECT 1 FROM note_drafts WHERE drafted_at_ms NOT BETWEEN 1 AND ?1",
        )?
        .exists([MAX_TIME])?,
    )?;

    // Decode every free-text column as UTF-8 before a preview can be confirmed.
    // SQLite's TEXT type and length checks alone permit embedded NULs.
    let mut records = db.prepare(
        "SELECT id, name, goal, code FROM projects
         UNION ALL SELECT id, title, description, '' FROM tasks",
    )?;
    let mut rows = records.query([])?;
    while let Some(r) = rows.next()? {
        let id: String = r.get(0)?;
        let name: String = r.get(1)?;
        let description: String = r.get(2)?;
        let code: String = r.get(3)?;
        verify(
            valid_id(&id)
                && !name.trim().is_empty()
                && !name.contains(['\0', '\r', '\n'])
                && !description.contains('\0')
                && !code.contains('\0'),
        )?;
    }
    let mut notes = db.prepare(
        "SELECT last_result, next_action, reference, 0 FROM resume_notes
         UNION ALL SELECT last_result, next_action, reference, 1 FROM note_drafts",
    )?;
    let mut rows = notes.query([])?;
    while let Some(r) = rows.next()? {
        let fields = Fields {
            last_result: r.get(0)?,
            next_action: r.get(1)?,
            reference: r.get(2)?,
        };
        verify(fields.validate(r.get(3)?).is_ok())?;
    }
    if version >= 2 {
        checklists(db)?;
    }
    if version >= 3 {
        sprints(db)?;
    }
    if version >= 4 {
        sessions(db)?;
    }
    if version >= 5 {
        reviews(db)?;
    }
    if version >= 6 {
        super::search::views(db)?;
        super::search::labels(db)?;
    }
    if version >= 7 {
        super::planning::load(db)?;
    }
    if version >= 8 {
        super::dependencies::load(db)?;
    }
    if version >= 15 {
        super::retrospectives::load(db)?;
    }
    if version >= 14 {
        super::cycles::load(db)?;
    }
    if version >= 13 {
        super::git::load(db, portable)?;
    }
    if version >= 12 {
        super::journal::load(db)?;
    }
    if version >= 11 {
        super::releases::load(db)?;
    }
    if version >= 10 {
        super::roadmap::load(db)?;
    }
    if version >= 9 {
        super::workflow::load(db)?;
        super::workflow::validate_history(db)?;
    }
    Ok(version)
}

fn reviews(db: &Connection) -> Result<()> {
    let mut stmt = db.prepare(
        "SELECT s.started_at_ms IS NOT NULL, s.ended_at_ms IS NOT NULL, r.outcome, r.result, r.improvement
         FROM sprint_reviews r JOIN sprints s ON s.id = r.sprint_id",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let assessment = Assessment {
            outcome: row
                .get::<_, Option<String>>(2)?
                .as_deref()
                .map(GoalOutcome::parse)
                .transpose()?,
            result: row.get(3)?,
            improvement: row.get(4)?,
        };
        verify(
            row.get(0)?
                && !assessment.empty()
                && assessment.normalize(row.get(1)?) == Ok(assessment),
        )?;
    }
    Ok(())
}

fn sessions(db: &Connection) -> Result<()> {
    verify(
        !db.prepare(
            "SELECT 1 FROM work_sessions w JOIN sprints s ON s.id = w.sprint_id
         WHERE s.started_at_ms IS NULL OR w.logged_at_ms NOT BETWEEN 1 AND ?1
            OR w.logged_rev > (SELECT revision FROM workspace_meta)",
        )?
        .exists([MAX_TIME])?,
    )?;
    let mut stmt = db.prepare("SELECT id, note FROM work_sessions")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let note: String = row.get(1)?;
        verify(valid_id(&id) && session_note(&note) == Ok(note.as_str()))?;
    }
    Ok(())
}

fn sprints(db: &Connection) -> Result<()> {
    verify(
        !db.prepare(
            "SELECT 1 FROM sprints GROUP BY project_id
             HAVING max(number) <> count(*) OR min(number) <> 1
                OR max(CASE WHEN ended_at_ms IS NULL THEN number END) <> max(number)
         UNION ALL SELECT 1 FROM sprints
             WHERE started_at_ms NOT BETWEEN 1 AND ?1 OR ended_at_ms NOT BETWEEN 1 AND ?1
         UNION ALL SELECT 1 FROM sprint_items i JOIN sprints s ON s.id = i.sprint_id
             JOIN tasks t ON t.id = i.task_id
             WHERE t.project_id <> s.project_id
                OR (s.ended_at_ms IS NULL) <> (i.stage_at_end IS NULL)
                OR (s.ended_at_ms IS NULL AND t.archived_at_ms IS NOT NULL)
                OR (s.started_at_ms IS NULL AND t.stage = 'done')",
        )?
        .exists([MAX_TIME])?,
    )?;
    let mut stmt = db.prepare("SELECT id, goal, session_target, review_date FROM sprints")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let goal: String = row.get(1)?;
        verify(valid_id(&id) && sprint_goal(&goal) == Ok(goal.as_str()))?;
        Review::stored(row.get(2)?, row.get(3)?)?;
    }
    let mut stmt =
        db.prepare("SELECT title_at_end FROM sprint_items WHERE title_at_end IS NOT NULL")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let title: String = row.get(0)?;
        verify(!title.trim().is_empty() && !title.contains(['\0', '\r', '\n']))?;
    }
    Ok(())
}

fn checklists(db: &Connection) -> Result<()> {
    verify(
        !db.prepare(
            "SELECT 1 FROM project_checks GROUP BY project_id
             HAVING min(position) <> 0 OR max(position) <> count(*) - 1
         UNION ALL SELECT 1 FROM tasks WHERE checks_started = 0
             AND (last_focus_rev IS NOT NULL OR stage = 'done')
         UNION ALL SELECT 1 FROM task_checks WHERE from_project = 1 GROUP BY task_id
             HAVING min(position) <> 0 OR max(position) <> count(*) - 1
         UNION ALL SELECT 1 FROM task_checks c JOIN tasks t ON c.task_id = t.id
             WHERE (c.from_project AND NOT t.checks_started)
                OR (t.stage = 'done' AND c.status = 'pending')
                OR c.position = 9223372036854775807",
        )?
        .exists([])?,
    )?;
    let mut labels = db.prepare(
        "SELECT NULL, label FROM project_checks UNION ALL SELECT id, label FROM task_checks",
    )?;
    let mut rows = labels.query([])?;
    while let Some(row) = rows.next()? {
        let id: Option<String> = row.get(0)?;
        let label: String = row.get(1)?;
        verify(id.as_deref().is_none_or(valid_id) && check_label(&label) == Ok(label.as_str()))?;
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
