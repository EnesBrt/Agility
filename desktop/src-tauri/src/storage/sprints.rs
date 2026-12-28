use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::Store;
use crate::domain::{
    Change, Error, Home, Result, Review, Selection, Sprint, SprintAction, SprintItem, Stage,
    WorkSession, now_ms, session_note, sprint_goal,
};

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<Sprint>>> {
    let mut items: HashMap<String, Vec<SprintItem>> = HashMap::new();
    let mut scope = db.prepare(
        "SELECT i.sprint_id, i.task_id, i.optional, i.stage_at_end, i.title_at_end
         FROM sprint_items i JOIN tasks t ON t.id = i.task_id
         ORDER BY i.sprint_id, i.optional, t.number",
    )?;
    let mut rows = scope.query([])?;
    while let Some(row) = rows.next()? {
        let stage: Option<String> = row.get(3)?;
        items.entry(row.get(0)?).or_default().push(SprintItem {
            task_id: row.get(1)?,
            optional: row.get(2)?,
            stage_at_end: stage.as_deref().map(Stage::parse).transpose()?,
            title_at_end: row.get(4)?,
        });
    }

    let mut sessions: HashMap<String, Vec<WorkSession>> = HashMap::new();
    let mut log = db.prepare(
        "SELECT sprint_id, id, logged_at_ms, note FROM work_sessions ORDER BY sprint_id, logged_rev DESC",
    )?;
    let mut rows = log.query([])?;
    while let Some(row) = rows.next()? {
        sessions.entry(row.get(0)?).or_default().push(WorkSession {
            id: row.get(1)?,
            logged_at: row.get(2)?,
            note: row.get(3)?,
        });
    }
    let mut projects: HashMap<String, Vec<Sprint>> = HashMap::new();
    let mut plans = db.prepare(
        "SELECT id, project_id, number, goal, session_target, review_date, started_at_ms, ended_at_ms
         FROM sprints ORDER BY project_id, number DESC",
    )?;
    let mut rows = plans.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        projects.entry(row.get(1)?).or_default().push(Sprint {
            items: items.remove(&id).unwrap_or_default(),
            sessions: sessions.remove(&id).unwrap_or_default(),
            id,
            number: row.get(2)?,
            goal: row.get(3)?,
            review: Review::stored(row.get(4)?, row.get(5)?)?,
            started_at: row.get(6)?,
            ended_at: row.get(7)?,
        });
    }
    Ok(projects)
}

fn validate_scope(
    db: &Connection,
    project: &str,
    sprint: &str,
    items: &[Selection],
    start: bool,
) -> Result<()> {
    let selected: HashMap<_, _> = items
        .iter()
        .map(|item| (item.task_id.to_string(), item.optional))
        .collect();
    if selected.len() != items.len() {
        return Err(Error::InvalidScope);
    }
    let mut tasks = db.prepare(
        "SELECT t.id, t.stage, i.optional FROM tasks t
         LEFT JOIN sprint_items i ON i.task_id = t.id AND i.sprint_id = ?1
         WHERE t.project_id = ?2 AND t.archived_at_ms IS NULL",
    )?;
    let mut rows = tasks.query([sprint, project])?;
    let mut found = 0;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let role = selected.get(&id).copied();
        // A completed card stays in its original group. This also prevents
        // adding previously completed work to pad a new sprint's progress.
        if row.get::<_, String>(1)? == "done" && row.get::<_, Option<bool>>(2)? != role {
            return Err(Error::InvalidScope);
        }
        if role.is_some() {
            found += 1;
        }
    }
    if found != items.len() {
        return Err(Error::InvalidScope);
    }
    if start && !items.iter().any(|item| !item.optional) {
        return Err(Error::MissingEssential);
    }
    Ok(())
}

// Archiving explicitly removes an item from the current plan. Work finished
// before a draft starts is already done and leaves the draft automatically.
pub(super) fn remove_from_plan(db: &Connection, id: Uuid, draft_only: bool) -> Result<()> {
    db.execute(
        "DELETE FROM sprint_items WHERE task_id = ?1 AND sprint_id IN
         (SELECT id FROM sprints WHERE ended_at_ms IS NULL AND (?2 = 0 OR started_at_ms IS NULL))",
        params![id.to_string(), draft_only],
    )?;
    Ok(())
}

fn apply(db: &Connection, action: SprintAction, revision: i64) -> Result<()> {
    let project = match &action {
        SprintAction::Save { project_id, .. }
        | SprintAction::End { project_id, .. }
        | SprintAction::LogSession { project_id, .. }
        | SprintAction::RemoveSession { project_id, .. }
        | SprintAction::Discard { project_id, .. } => project_id.to_string(),
    };
    if !db
        .prepare("SELECT 1 FROM projects WHERE id = ?1 AND archived_at_ms IS NULL")?
        .exists([&project])?
    {
        return Err(Error::InvalidProject);
    }
    let current: Option<(String, bool)> = db.query_row(
        "SELECT id, started_at_ms IS NOT NULL FROM sprints WHERE project_id = ?1 AND ended_at_ms IS NULL",
        [&project], |r| Ok((r.get(0)?, r.get(1)?)),
    ).optional()?;
    let active = current.as_ref().is_some_and(|(_, started)| *started);
    let existing = current.map(|(id, _)| id);
    let require_active = |id: Uuid| {
        let key = id.to_string();
        if !active || existing.as_ref() != Some(&key) {
            return Err(Error::SprintChanged);
        }
        Ok(key)
    };
    match action {
        SprintAction::Save {
            id,
            goal,
            review,
            items,
            start,
            ..
        } => {
            if id.map(|id| id.to_string()) != existing || (active && !start) {
                return Err(Error::SprintChanged);
            }
            let goal = sprint_goal(&goal)?;
            let (sessions, date) = review.fields()?;
            let key = id.unwrap_or_else(Uuid::new_v4).to_string();
            validate_scope(db, &project, &key, &items, start)?;
            let stamp = (start && !active).then(now_ms).transpose()?;
            if id.is_none() {
                db.execute(
                    "INSERT INTO sprints (id, project_id, number, goal, session_target, review_date, started_at_ms)
                     VALUES (?1, ?2, (SELECT count(*) + 1 FROM sprints WHERE project_id = ?2), ?3, ?4, ?5, ?6)",
                    params![key, project, goal, sessions, date, stamp],
                )?;
            } else {
                db.execute(
                    "UPDATE sprints SET goal = ?1, session_target = ?2, review_date = ?3,
                     started_at_ms = coalesce(started_at_ms, ?4) WHERE id = ?5",
                    params![goal, sessions, date, stamp, key],
                )?;
                db.execute("DELETE FROM sprint_items WHERE sprint_id = ?1", [&key])?;
            }
            let mut insert = db.prepare(
                "INSERT INTO sprint_items (sprint_id, task_id, optional) VALUES (?1, ?2, ?3)",
            )?;
            for item in items {
                insert.execute(params![key, item.task_id.to_string(), item.optional])?;
            }
        }
        SprintAction::Discard { id, .. } => {
            let key = id.to_string();
            if active || existing.as_ref() != Some(&key) {
                return Err(Error::SprintChanged);
            }
            db.execute("DELETE FROM sprints WHERE id = ?1", [key])?;
        }
        SprintAction::LogSession { id, note, .. } => {
            let key = require_active(id)?;
            db.execute(
                "INSERT INTO work_sessions (id, sprint_id, logged_rev, logged_at_ms, note)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    Uuid::new_v4().to_string(),
                    key,
                    revision,
                    now_ms()?,
                    session_note(&note)?
                ],
            )?;
        }
        SprintAction::RemoveSession { id, session_id, .. } => {
            let key = require_active(id)?;
            if db.execute(
                "DELETE FROM work_sessions WHERE id = ?1 AND sprint_id = ?2",
                params![session_id.to_string(), key],
            )? != 1
            {
                return Err(Error::SprintChanged);
            }
        }
        SprintAction::End { id, .. } => {
            let key = require_active(id)?;
            db.execute(
                "UPDATE sprint_items SET (title_at_end, stage_at_end) =
                 (SELECT title, stage FROM tasks WHERE id = sprint_items.task_id) WHERE sprint_id = ?1",
                [&key],
            )?;
            db.execute(
                "UPDATE sprints SET ended_at_ms = ?1 WHERE id = ?2",
                params![now_ms()?, key],
            )?;
        }
    }
    Ok(())
}

impl Store {
    pub fn sprint_action(&mut self, change: Change, action: SprintAction) -> Result<Home> {
        self.change(change, |db, revision| apply(db, action, revision))
    }
}
