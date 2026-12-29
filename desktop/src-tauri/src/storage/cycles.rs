use crate::domain::{Error, Result, Stage, TaskCycle, now_ms};
use rusqlite::{Connection, params};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

/// A cycle spans time in queues, testing and pauses until Done. Re-entering
/// the active stages keeps the first start. Reopening starts a new cycle.
pub(super) fn transition(
    db: &Connection,
    id: Uuid,
    from: Stage,
    to: Stage,
    next: i64,
) -> Result<()> {
    let key = id.to_string();
    if to.eligible() && !from.eligible() {
        db.execute(
            "INSERT INTO task_cycles(first_rev,task_id,started_at_ms) VALUES(?1,?2,?3)
            ON CONFLICT(task_id) WHERE completed_at_ms IS NULL DO NOTHING",
            params![next, key, now_ms()?],
        )?;
    } else if to == Stage::Done {
        let now = now_ms()?;
        let closed = db.execute(
            "UPDATE task_cycles SET completed_at_ms=?1 WHERE task_id=?2 AND completed_at_ms IS NULL",
            params![now, key],
        )?;
        if closed == 0 {
            db.execute(
                "INSERT INTO task_cycles(first_rev,task_id,completed_at_ms) VALUES(?1,?2,?3)",
                params![next, key, now],
            )?;
        }
    }
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<TaskCycle>>> {
    let mut cycles: HashMap<String, Vec<TaskCycle>> = HashMap::new();
    let mut stmt = db.prepare(
        "SELECT t.project_id,c.task_id,c.started_at_ms,c.completed_at_ms,
         c.first_rev <= (SELECT revision FROM workspace_meta) AND
         (c.completed_at_ms IS NOT NULL OR (t.stage<>'done' AND t.archived_at_ms IS NULL))
         FROM task_cycles c JOIN tasks t ON t.id=c.task_id ORDER BY c.first_rev",
    )?;
    let mut rows = stmt.query([])?;
    // Rows arrive in revision order. Once an open cycle appears there cannot
    // be any later entry for that task. Avoid scanning history per open row.
    let mut open = HashSet::new();
    while let Some(row) = rows.next()? {
        let task_id: String = row.get(1)?;
        let completed_at: Option<i64> = row.get(3)?;
        if !row.get::<_, bool>(4)? || open.contains(&task_id) {
            return Err(Error::InvalidWorkspace);
        }
        if completed_at.is_none() {
            open.insert(task_id.clone());
        }
        cycles.entry(row.get(0)?).or_default().push(TaskCycle {
            task_id,
            started_at: row.get(2)?,
            completed_at,
        });
    }
    Ok(cycles)
}
