use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::tasks::locate;
use crate::domain::{CheckStatus, Error, Result, Stage, check_label};

pub(super) fn set_definition(db: &Connection, id: Uuid, labels: &[String]) -> Result<()> {
    let project = id.to_string();
    db.execute(
        "DELETE FROM project_checks WHERE project_id = ?1",
        [&project],
    )?;
    let mut insert =
        db.prepare("INSERT INTO project_checks (project_id, position, label) VALUES (?1, ?2, ?3)")?;
    for (position, label) in labels.iter().enumerate() {
        let position = i64::try_from(position).map_err(|_| Error::InvalidCheck)?;
        insert.execute(params![project, position, label])?;
    }
    Ok(())
}

fn editable(db: &Connection, id: Uuid) -> Result<String> {
    let task = locate(db, id)?;
    task.require_open()?;
    if task.stage == Stage::Done {
        return Err(Error::InvalidTask);
    }
    Ok(task.project)
}

// When a personal check already has this label, keep its identity and result.
// It now belongs to the snapshot and follows the project's original order.
fn attach(db: &Connection, task: &str, project: &str) -> Result<usize> {
    let mut definition = db.prepare(
        "SELECT position, label FROM project_checks WHERE project_id = ?1 ORDER BY position",
    )?;
    let mut rows = definition.query([project])?;
    let mut write = db.prepare(
        "INSERT INTO task_checks (id, task_id, from_project, position, label)
         VALUES (?1, ?2, 1, ?3, ?4)
         ON CONFLICT(task_id, label) DO UPDATE SET from_project = 1, position = excluded.position",
    )?;
    let mut count = 0;
    while let Some(row) = rows.next()? {
        count += write.execute(params![
            Uuid::new_v4().to_string(),
            task,
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?
        ])?;
    }
    Ok(count)
}

// Called in the same transaction as every move, including direct moves to Done.
// Returning PendingChecks rolls the whole move and its first snapshot back.
pub(super) fn on_move(db: &Connection, id: Uuid, stage: Stage, skip_pending: bool) -> Result<()> {
    if !stage.eligible() && stage != Stage::Done {
        return Ok(());
    }
    let task = id.to_string();
    let first: Option<String> = db.query_row(
        "UPDATE tasks SET checks_started = 1 WHERE id = ?1 AND checks_started = 0 RETURNING project_id",
        [&task], |row| row.get(0),
    ).optional()?;
    if let Some(project) = first {
        attach(db, &task, &project)?;
    }
    if stage == Stage::Done {
        if skip_pending {
            db.execute(
                "UPDATE task_checks SET status = 'skipped' WHERE task_id = ?1 AND status = 'pending'",
                [&task],
            )?;
        } else if db
            .prepare("SELECT 1 FROM task_checks WHERE task_id = ?1 AND status = 'pending'")?
            .exists([&task])?
        {
            return Err(Error::PendingChecks);
        }
    }
    Ok(())
}

/// Opt in on an older task that started without any project checks.
pub(super) fn apply_definition(db: &Connection, id: Uuid) -> Result<()> {
    let project = editable(db, id)?;
    let task = id.to_string();
    let allowed = db
        .prepare(
            "SELECT 1 FROM tasks WHERE id = ?1 AND checks_started = 1
         AND NOT EXISTS (SELECT 1 FROM task_checks WHERE task_id = ?1 AND from_project = 1)",
        )?
        .exists([&task])?;
    if !allowed || attach(db, &task, &project)? == 0 {
        return Err(Error::InvalidCheck);
    }
    Ok(())
}

fn require_one(changed: usize) -> Result<()> {
    if changed == 1 {
        Ok(())
    } else {
        Err(Error::InvalidCheck)
    }
}

pub(super) fn save(db: &Connection, id: Uuid, check_id: Option<Uuid>, label: &str) -> Result<()> {
    editable(db, id)?;
    let label = check_label(label)?;
    let task = id.to_string();
    let check = check_id.unwrap_or_else(Uuid::new_v4).to_string();
    if db
        .prepare("SELECT 1 FROM task_checks WHERE task_id = ?1 AND label = ?2 AND id <> ?3")?
        .exists(params![task, label, check])?
    {
        return Err(Error::DuplicateCheck);
    }
    if check_id.is_some() {
        require_one(db.execute(
            "UPDATE task_checks SET status = CASE WHEN label = ?1 THEN status ELSE 'pending' END,
             label = ?1 WHERE task_id = ?2 AND id = ?3 AND from_project = 0",
            params![label, task, check],
        )?)
    } else {
        let last: i64 = db.query_row(
            "SELECT coalesce(max(position), -1) FROM task_checks WHERE task_id = ?1 AND from_project = 0",
            [&task], |r| r.get(0),
        )?;
        let position = last
            .checked_add(1)
            .filter(|n| *n < i64::MAX)
            .ok_or(Error::InvalidWorkspace)?;
        db.execute(
            "INSERT INTO task_checks (id, task_id, from_project, position, label) VALUES (?1, ?2, 0, ?3, ?4)",
            params![check, task, position, label],
        )?;
        Ok(())
    }
}

pub(super) fn remove(db: &Connection, id: Uuid, check_id: Uuid) -> Result<()> {
    editable(db, id)?;
    require_one(db.execute(
        "DELETE FROM task_checks WHERE task_id = ?1 AND id = ?2 AND from_project = 0",
        params![id.to_string(), check_id.to_string()],
    )?)
}

pub(super) fn set_status(
    db: &Connection,
    id: Uuid,
    check_id: Uuid,
    status: CheckStatus,
) -> Result<()> {
    editable(db, id)?;
    require_one(db.execute(
        "UPDATE task_checks SET status = ?1 WHERE task_id = ?2 AND id = ?3",
        params![status.code(), id.to_string(), check_id.to_string()],
    )?)
}
