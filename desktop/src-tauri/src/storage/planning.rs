use crate::domain::{Criterion, Error, Level, Plan, Result};
use rusqlite::{Connection, params};
use std::collections::HashMap;
use uuid::Uuid;

use super::tasks::locate;

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Plan>> {
    let mut plans = HashMap::new();
    let mut stmt = db.prepare(
        "SELECT work.task_id, work.level, work.parent_id, work.estimate_minutes,
                t.project_id, p.project_id, coalesce(parent.level, 'task')
         FROM task_plans work JOIN tasks t ON work.task_id=t.id
         LEFT JOIN tasks p ON p.id=work.parent_id
         LEFT JOIN task_plans parent ON parent.task_id=work.parent_id",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let parent_id = row
            .get::<_, Option<String>>(2)?
            .map(|id| Uuid::parse_str(&id).map_err(|_| Error::InvalidWorkspace))
            .transpose()?;
        let level = Level::parse(&row.get::<_, String>(1)?)?;
        let parent = if parent_id.is_some() {
            if Some(row.get::<_, String>(4)?) != row.get::<_, Option<String>>(5)? {
                return Err(Error::InvalidWorkspace);
            }
            Some(Level::parse(&row.get::<_, String>(6)?)?)
        } else {
            None
        };
        if !level.accepts(parent) {
            return Err(Error::InvalidWorkspace);
        }
        plans.insert(
            id,
            Plan {
                level,
                parent_id,
                estimate_minutes: row.get(3)?,
                criteria: vec![],
            },
        );
    }
    let mut stmt = db.prepare(
        "SELECT task_id, position, description, met FROM acceptance_criteria ORDER BY task_id,position"
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let plan = plans
            .get_mut(&row.get::<_, String>(0)?)
            .ok_or(Error::InvalidWorkspace)?;
        if row.get::<_, i64>(1)? != plan.criteria.len() as i64 {
            return Err(Error::InvalidWorkspace);
        }
        plan.criteria.push(Criterion {
            description: row.get(2)?,
            met: row.get(3)?,
        });
    }
    for plan in plans.values() {
        plan.validate().map_err(|_| Error::InvalidWorkspace)?;
    }
    Ok(plans)
}

pub(super) fn save(db: &Connection, id: Uuid, plan: Plan) -> Result<()> {
    plan.validate()?;
    let task_key = id.to_string();
    let parent = if let Some(parent_id) = plan.parent_id {
        if parent_id == id {
            return Err(Error::InvalidParent);
        }
        let owner = locate(db, id)?;
        let parent = locate(db, parent_id).map_err(|e| {
            if e == Error::InvalidTask {
                Error::InvalidParent
            } else {
                e
            }
        })?;
        let parent_key = parent_id.to_string();
        if parent.project != owner.project
            || (parent.archived
                && !db
                    .prepare("SELECT 1 FROM task_plans WHERE task_id=?1 AND parent_id=?2")?
                    .exists([&task_key, &parent_key])?)
        {
            return Err(Error::InvalidParent);
        }
        let code: String = db.query_row(
            "SELECT coalesce((SELECT level FROM task_plans WHERE task_id=?1),'task')",
            [&parent_key],
            |r| r.get(0),
        )?;
        Some(Level::parse(&code)?)
    } else {
        None
    };
    if !plan.level.accepts(parent) {
        return Err(Error::InvalidParent);
    }

    // Switching a level must preserve existing child links, including archived cards.
    let mut stmt = db.prepare("SELECT DISTINCT level FROM task_plans WHERE parent_id=?1")?;
    let mut rows = stmt.query([&task_key])?;
    while let Some(row) = rows.next()? {
        if !Level::parse(&row.get::<_, String>(0)?)?.accepts(Some(plan.level)) {
            return Err(Error::HasChildren);
        }
    }
    db.execute("DELETE FROM task_plans WHERE task_id=?1", [&task_key])?;
    if plan == Plan::default() {
        return Ok(());
    }
    db.execute(
        "INSERT INTO task_plans(task_id,level,parent_id,estimate_minutes) VALUES (?1,?2,?3,?4)",
        params![
            task_key,
            plan.level.code(),
            plan.parent_id.map(|v| v.to_string()),
            plan.estimate_minutes
        ],
    )?;
    let mut insert = db.prepare(
        "INSERT INTO acceptance_criteria(task_id,position,description,met)
                                 VALUES (?1,?2,?3,?4)",
    )?;
    for (position, entry) in plan.criteria.iter().enumerate() {
        insert.execute(params![
            task_key,
            position as i64,
            entry.description,
            entry.met
        ])?;
    }
    Ok(())
}

pub(super) fn mark(db: &Connection, id: Uuid, index: u32, met: bool) -> Result<()> {
    locate(db, id)?.require_open()?;
    if db.execute(
        "UPDATE acceptance_criteria SET met=?1 WHERE task_id=?2 AND position=?3",
        params![met, id.to_string(), index],
    )? != 1
    {
        return Err(Error::InvalidCriteria);
    }
    Ok(())
}
