use super::{roadmap::active_project, validate::valid_id};
use crate::domain::{
    Error, ExperimentOutcome, Reflection, Result, RetroAction, Retrospective, now_ms,
};
use rusqlite::{Connection, OptionalExtension, params};
use std::collections::HashMap;
use uuid::Uuid;

fn previous(db: &Connection, project: &str) -> Result<String> {
    let experiment: Option<String> = db
        .query_row(
            "SELECT improvement FROM retrospectives
        WHERE project_id=?1 AND completed_at_ms IS NOT NULL ORDER BY created_rev DESC LIMIT 1",
            [project],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(experiment) = experiment {
        return Ok(experiment);
    }
    let mut stmt = db.prepare(
        "SELECT r.improvement FROM sprint_reviews r JOIN sprints s ON r.sprint_id=s.id
        WHERE s.project_id=?1 AND s.ended_at_ms IS NOT NULL ORDER BY s.number DESC",
    )?;
    for value in stmt.query_map([project], |row| row.get::<_, String>(0))? {
        let value = value?;
        if !value.trim().is_empty() {
            return Ok(value);
        }
    }
    Ok(String::new())
}

fn finished_sprint(db: &Connection, project: &str, sprint: &str) -> Result<bool> {
    Ok(db
        .prepare_cached(
            "SELECT 1 FROM sprints WHERE project_id=?1 AND id=?2 AND ended_at_ms IS NOT NULL",
        )?
        .exists([project, sprint])?)
}

pub(super) fn apply(
    db: &Connection,
    project_id: Uuid,
    action: RetroAction,
    next: i64,
) -> Result<()> {
    let project = project_id.to_string();
    active_project(db, &project)?;
    match action {
        RetroAction::Discard { id } => {
            let removed = db.execute(
                "DELETE FROM retrospectives WHERE project_id=?1 AND id=?2 AND completed_at_ms IS NULL",
                [&project, &id.to_string()],
            )?;
            if removed != 1 {
                return Err(Error::InvalidReflection);
            }
        }
        RetroAction::Save {
            id,
            reflection,
            finish,
        } => {
            let draft: Option<(String, String)> = db
                .query_row(
                    "SELECT id,previous FROM retrospectives
                     WHERE project_id=?1 AND completed_at_ms IS NULL",
                    [&project],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            let prior = match (id, draft) {
                (Some(key), Some((existing, prior))) if key.to_string() == existing => prior,
                (None, None) => previous(db, &project)?,
                _ => return Err(Error::InvalidReflection),
            };
            reflection.validate(&prior, finish)?;
            let sprint = reflection.sprint_id.map(|id| id.to_string());
            if let Some(ref sid) = sprint
                && !finished_sprint(db, &project, sid)?
            {
                return Err(Error::InvalidReflection);
            }
            let done = if finish { Some(now_ms()?) } else { None };
            db.execute(
                "INSERT INTO retrospectives VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
                 ON CONFLICT(id) DO UPDATE SET sprint_id=excluded.sprint_id,
                 completed_at_ms=excluded.completed_at_ms, outcome=excluded.outcome,
                 worked=excluded.worked, friction=excluded.friction, improvement=excluded.improvement",
                params![
                    id.unwrap_or_else(Uuid::new_v4).to_string(), project, sprint, next, done, prior,
                    reflection.outcome.map(ExperimentOutcome::code), reflection.worked,
                    reflection.friction, reflection.improvement
                ],
            )?;
        }
    }
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<Retrospective>>> {
    let mut result: HashMap<String, Vec<Retrospective>> = HashMap::new();
    let mut query = db.prepare(
        "SELECT id,project_id,sprint_id,completed_at_ms,previous,outcome,worked,friction,improvement,
         created_rev <= (SELECT revision FROM workspace_meta)
         FROM retrospectives ORDER BY created_rev DESC",
    )?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let project: String = row.get(1)?;
        let sprint: Option<String> = row.get(2)?;
        let completed_at: Option<i64> = row.get(3)?;
        let previous: String = row.get(4)?;
        if !valid_id(&id) || !row.get::<_, bool>(9)? {
            return Err(Error::InvalidWorkspace);
        }
        if let Some(sid) = &sprint
            && !finished_sprint(db, &project, sid)?
        {
            return Err(Error::InvalidWorkspace);
        }
        let reflection = Reflection {
            sprint_id: sprint
                .map(|v| v.parse())
                .transpose()
                .map_err(|_| Error::InvalidWorkspace)?,
            outcome: row
                .get::<_, Option<String>>(5)?
                .as_deref()
                .map(ExperimentOutcome::parse)
                .transpose()?,
            worked: row.get(6)?,
            friction: row.get(7)?,
            improvement: row.get(8)?,
        };
        reflection
            .validate(&previous, completed_at.is_some())
            .map_err(|_| Error::InvalidWorkspace)?;
        let entries = result.entry(project).or_default();
        if completed_at.is_none() && !entries.is_empty()
            || entries
                .last()
                .is_some_and(|newer| newer.previous != reflection.improvement)
        {
            return Err(Error::InvalidWorkspace);
        }
        entries.push(Retrospective {
            id: id.parse().map_err(|_| Error::InvalidWorkspace)?,
            completed_at,
            previous,
            reflection,
        });
    }
    Ok(result)
}
