use crate::domain::{Error, Result, Stage, TaskCycle, now_ms};
use rusqlite::{Connection, params};
use std::collections::HashMap;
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
        if db.execute("UPDATE task_cycles SET completed_at_ms=?1 WHERE task_id=?2 AND completed_at_ms IS NULL",
            params![now,key])?==0{
            db.execute("INSERT INTO task_cycles(first_rev,task_id,completed_at_ms) VALUES(?1,?2,?3)",
                params![next,key,now])?;
        }
    }
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<TaskCycle>>> {
    let mut cycles: HashMap<String, Vec<TaskCycle>> = HashMap::new();
    let mut stmt = db.prepare(
        "SELECT t.project_id,c.task_id,c.started_at_ms,c.completed_at_ms,
         c.first_rev <= (SELECT revision FROM workspace_meta) AND
         (c.completed_at_ms IS NOT NULL OR (t.stage<>'done' AND t.archived_at_ms IS NULL AND
          NOT EXISTS(SELECT 1 FROM task_cycles n WHERE n.task_id=t.id AND n.first_rev>c.first_rev)))
         FROM task_cycles c JOIN tasks t ON t.id=c.task_id ORDER BY c.first_rev",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        if !row.get::<_, bool>(4)? {
            return Err(Error::InvalidWorkspace);
        }
        cycles.entry(row.get(0)?).or_default().push(TaskCycle {
            task_id: row.get(1)?,
            started_at: row.get(2)?,
            completed_at: row.get(3)?,
        });
    }
    Ok(cycles)
}
