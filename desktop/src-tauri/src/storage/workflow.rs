use super::tasks::{self, locate};
use crate::domain::{
    BoardColumn, Error, Result, Stage, TaskAction, default_columns, valid_column_name,
    validate_columns,
};
use rusqlite::{Connection, OptionalExtension, params};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Workflows {
    pub columns: HashMap<String, Vec<BoardColumn>>,
    pub placements: HashMap<String, Uuid>,
}

pub(super) fn load(db: &Connection) -> Result<Workflows> {
    let mut result = Workflows::default();
    let mut stmt = db.prepare(
        "SELECT project_id,id,stage,name,wip_limit,position FROM workflow_columns
         ORDER BY project_id,position",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let columns = result.columns.entry(row.get(0)?).or_default();
        if row.get::<_, i64>(5)? != columns.len() as i64 {
            return Err(Error::InvalidWorkspace);
        }
        columns.push(BoardColumn {
            id: row.get(1)?,
            stage: Stage::parse(&row.get::<_, String>(2)?)?,
            name: row.get(3)?,
            limit: row.get(4)?,
        });
    }
    for columns in result.columns.values() {
        validate_columns(columns).map_err(|_| Error::InvalidWorkspace)?;
    }
    let mut stmt = db.prepare(
        "SELECT p.task_id, p.column_id,
                c.stage=t.stage AND t.project_id=p.project_id AND t.archived_at_ms IS NULL
         FROM task_columns p JOIN tasks t ON t.id=p.task_id
         JOIN workflow_columns c ON p.project_id=c.project_id AND p.column_id=c.id",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        if !row.get::<_, bool>(2)? {
            return Err(Error::InvalidWorkspace);
        }
        let key =
            Uuid::parse_str(&row.get::<_, String>(1)?).map_err(|_| Error::InvalidWorkspace)?;
        result.placements.insert(row.get(0)?, key);
    }
    Ok(result)
}

pub(super) fn validate_history(db: &Connection) -> Result<()> {
    let mut stmt = db.prepare(
        "SELECT stage_at_end,column_at_end FROM sprint_items WHERE column_at_end IS NOT NULL",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        if !valid_column_name(
            &row.get::<_, String>(1)?,
            Stage::parse(&row.get::<_, String>(0)?)?,
        ) {
            return Err(Error::InvalidWorkspace);
        }
    }
    Ok(())
}

fn extra(db: &Connection, id: Uuid) -> Result<Option<String>> {
    Ok(db
        .query_row(
            "SELECT column_id FROM task_columns WHERE task_id=?1",
            [id.to_string()],
            |row| row.get(0),
        )
        .optional()?)
}

pub(super) fn place(
    db: &Connection,
    project: &str,
    id: Uuid,
    stage: Stage,
    column: Option<Uuid>,
    before: Option<Uuid>,
) -> Result<bool> {
    let target = column.map(|id| id.to_string());
    let previous = extra(db, id)?;
    if let Some(anchor) = before
        && (id == anchor || extra(db, anchor)? != target)
    {
        return Err(Error::InvalidMove);
    }
    if let Some(key) = target.as_ref()
        && !db
            .prepare("SELECT 1 FROM workflow_columns WHERE project_id=?1 AND id=?2 AND stage=?3")?
            .exists(params![project, key, stage.code()])?
    {
        return Err(Error::InvalidMove);
    }
    if target == previous {
        return Ok(false);
    }
    db.execute(
        "DELETE FROM task_columns WHERE task_id=?1",
        [id.to_string()],
    )?;
    if let Some(key) = target {
        db.execute(
            "INSERT INTO task_columns(task_id,project_id,column_id) VALUES (?1,?2,?3)",
            params![id.to_string(), project, key],
        )?;
    }
    Ok(true)
}

pub(super) fn configure(db: &Connection, id: Uuid, columns: Vec<BoardColumn>) -> Result<()> {
    validate_columns(&columns)?;
    let project = id.to_string();
    if !db
        .prepare("SELECT 1 FROM projects WHERE id=?1 AND archived_at_ms IS NULL")?
        .exists([&project])?
    {
        return Err(Error::InvalidProject);
    }
    let mut configured = load(db)?;
    let old = configured
        .columns
        .remove(&project)
        .unwrap_or_else(default_columns);
    let incoming: HashMap<_, _> = columns.iter().map(|c| (c.id.as_str(), c.stage)).collect();
    let mut removed = HashMap::new();
    let mut affected = HashSet::new();
    for (position, column) in old.iter().enumerate() {
        if let Some(&stage) = incoming.get(column.id.as_str()) {
            if stage != column.stage {
                return Err(Error::InvalidWorkflow);
            }
        } else {
            removed.insert(column.id.clone(), position);
            affected.insert(column.stage.code());
        }
    }
    // Preserve the relative order in each original column. Cards that lose a
    // custom column join the end of the matching base column, in board order.
    for role in affected {
        let stage = Stage::parse(role)?;
        let mut tasks = tasks::column(db, &project, stage)?;
        tasks.sort_by_key(|id| {
            configured
                .placements
                .get(id)
                .and_then(|key| removed.get(&key.to_string()))
                .map_or(0, |i| i + 1)
        });
        tasks::rewrite(db, &project, &[(stage, tasks)])?;
    }
    let retained = {
        let mut stmt =
            db.prepare("SELECT task_id,column_id FROM task_columns WHERE project_id=?1")?;
        stmt.query_map([&project], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?
    };
    db.execute(
        "DELETE FROM workflow_columns WHERE project_id=?1",
        [&project],
    )?;
    if columns == default_columns() {
        return Ok(());
    }
    let mut insert = db.prepare(
        "INSERT INTO workflow_columns(project_id,id,stage,name,wip_limit,position)
         VALUES (?1,?2,?3,?4,?5,?6)",
    )?;
    for (position, column) in columns.iter().enumerate() {
        insert.execute(params![
            project,
            column.id,
            column.stage.code(),
            column.name,
            column.limit,
            position as i64
        ])?;
    }
    for (task, key) in retained {
        if incoming.contains_key(key.as_str()) {
            db.execute(
                "INSERT INTO task_columns(task_id,project_id,column_id) VALUES (?1,?2,?3)",
                params![task, project, key],
            )?;
        }
    }
    Ok(())
}

type Excess = HashMap<String, (i64, i64)>;

fn over_capacity(db: &Connection, project: &str) -> Result<Excess> {
    let mut stmt = db.prepare(
        "WITH counts AS (
          SELECT coalesce(p.column_id,t.stage) AS destination,count(*) AS n
          FROM tasks t LEFT JOIN task_columns p ON t.id=p.task_id
          WHERE t.project_id=?1 AND t.archived_at_ms IS NULL GROUP BY destination
         )
         SELECT c.id,counts.n,c.wip_limit FROM workflow_columns c
         JOIN counts ON counts.destination=c.id
         WHERE c.project_id=?1 AND counts.n>c.wip_limit",
    )?;
    Ok(stmt
        .query_map([project], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?))))?
        .collect::<rusqlite::Result<_>>()?)
}

/// An existing overrun is allowed to remain while a developer works it down.
/// Only an increase in load or a tighter limit requires a new confirmation.
pub(super) struct Capacity {
    project: String,
    prior: Excess,
}

impl Capacity {
    pub(super) fn watch(db: &Connection, action: &TaskAction) -> Result<Option<Self>> {
        let project = match action {
            TaskAction::ConfigureBoard {
                project_id,
                proceed_limit: false,
                ..
            }
            | TaskAction::Add {
                project_id,
                proceed_limit: false,
                ..
            } => project_id.to_string(),
            TaskAction::Archive {
                id,
                archived: false,
                proceed_limit: false,
            }
            | TaskAction::Move {
                id,
                proceed_limit: false,
                ..
            } => locate(db, *id)?.project,
            _ => return Ok(None),
        };
        if !matches!(action, TaskAction::ConfigureBoard { .. })
            && !db
                .prepare(
                    "SELECT 1 FROM workflow_columns WHERE project_id=?1 AND wip_limit IS NOT NULL",
                )?
                .exists([&project])?
        {
            return Ok(None);
        }
        Ok(Some(Self {
            prior: over_capacity(db, &project)?,
            project,
        }))
    }
    pub(super) fn check(self, db: &Connection) -> Result<()> {
        for (key, (count, limit)) in over_capacity(db, &self.project)? {
            if self
                .prior
                .get(&key)
                .is_none_or(|&(old_count, old_limit)| count > old_count || limit < old_limit)
            {
                return Err(Error::WipLimit);
            }
        }
        Ok(())
    }
}
