use rusqlite::{Connection, OptionalExtension, params};
use uuid::Uuid;

use super::{Activity, Store, checks, dependencies, planning, search, sprints, workflow};
use crate::domain::{
    Change, Details, Error, Home, Result, Stage, TaskAction, insert_before, now_ms,
};

pub(super) struct Location {
    pub(super) project: String,
    pub stage: Stage,
    pub archived: bool,
    pub project_archived: bool,
}

impl Location {
    pub fn require_open(&self) -> Result<()> {
        if self.archived || self.project_archived {
            return Err(Error::InvalidTask);
        }
        Ok(())
    }
}

pub(super) fn locate(db: &Connection, id: Uuid) -> Result<Location> {
    let (project, stage, archived, project_archived) = db.query_row(
        "SELECT t.project_id, t.stage, t.archived_at_ms IS NOT NULL, p.archived_at_ms IS NOT NULL
         FROM tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?1",
        [id.to_string()],
        |row| Ok((row.get(0)?, row.get::<_, String>(1)?, row.get(2)?, row.get(3)?)),
    ).optional()?.ok_or(Error::InvalidTask)?;
    Ok(Location {
        project,
        stage: Stage::parse(&stage)?,
        archived,
        project_archived,
    })
}

fn slot(value: usize) -> Result<i64> {
    i64::try_from(value).map_err(|_| Error::InvalidWorkspace)
}

pub(super) fn column(db: &Connection, project: &str, stage: Stage) -> Result<Vec<String>> {
    let mut stmt = db.prepare_cached(
        "SELECT id, position FROM tasks WHERE project_id = ?1 AND stage = ?2
         AND archived_at_ms IS NULL ORDER BY position",
    )?;
    let mut rows = stmt.query([project, stage.code()])?;
    let mut ids = vec![];
    while let Some(row) = rows.next()? {
        if row.get::<_, i64>(1)? != slot(ids.len())? {
            return Err(Error::InvalidWorkspace);
        }
        ids.push(row.get(0)?);
    }
    Ok(ids)
}

fn check_size(db: &Connection, project: &str, stage: Stage, size: usize) -> Result<()> {
    let valid: bool = db.query_row(
        "SELECT count(*) = ?3 AND (count(*) = 0 OR (min(position) = 0 AND max(position) = ?3 - 1))
         FROM tasks WHERE project_id = ?1 AND stage = ?2 AND archived_at_ms IS NULL",
        params![project, stage.code(), slot(size)?],
        |row| row.get(0),
    )?;
    if !valid {
        return Err(Error::InvalidWorkspace);
    }
    Ok(())
}

pub(super) fn rewrite(
    db: &Connection,
    project: &str,
    groups: &[(Stage, Vec<String>)],
) -> Result<()> {
    // SQLite checks the unique slot index immediately. Park every affected
    // column above both live ranges before assigning any final positions.
    let total: usize = groups.iter().map(|(_, ids)| ids.len()).sum();
    let offset = i64::try_from(total)
        .ok()
        .and_then(|n| n.checked_add(2))
        .filter(|n| n.checked_mul(2).is_some())
        .ok_or(Error::InvalidWorkspace)?;
    for (stage, _) in groups {
        db.execute(
            "UPDATE tasks SET position = position + ?1
             WHERE project_id = ?2 AND stage = ?3 AND archived_at_ms IS NULL",
            params![offset, project, stage.code()],
        )?;
    }
    let mut write =
        db.prepare_cached("UPDATE tasks SET stage = ?1, position = ?2 WHERE id = ?3")?;
    for (stage, ids) in groups {
        for (position, id) in ids.iter().enumerate() {
            write.execute(params![stage.code(), slot(position)?, id])?;
        }
    }
    for (stage, ids) in groups {
        check_size(db, project, *stage, ids.len())?;
    }
    Ok(())
}

fn add(db: &Connection, project_id: Uuid, details: Details) -> Result<()> {
    details.validate()?;
    let project = project_id.to_string();
    let number: i64 = db
        .query_row(
            "SELECT next_task_no FROM projects WHERE id = ?1 AND archived_at_ms IS NULL",
            [&project],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(Error::InvalidProject)?;
    let position = column(db, &project, Stage::Backlog)?.len();
    let id = Uuid::new_v4();
    db.execute(
        "INSERT INTO tasks (id, project_id, number, title, description, kind, priority, position, created_at_ms)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![id.to_string(), project, number, details.title.trim(), details.description,
                details.kind.code(), details.priority.code(), slot(position)?, now_ms()?],
    )?;
    db.execute(
        "UPDATE projects SET next_task_no = ?1 WHERE id = ?2",
        params![
            number
                .checked_add(1)
                .filter(|v| *v < i64::MAX)
                .ok_or(Error::Storage)?,
            project
        ],
    )?;
    search::set_labels(db, id, details.labels)?;
    planning::save(db, id, details.plan)?;
    check_size(db, &project, Stage::Backlog, position + 1)
}

fn archive(db: &Connection, id: Uuid, archived: bool) -> Result<()> {
    let location = locate(db, id)?;
    if location.archived == archived || location.project_archived {
        return Err(Error::InvalidTask);
    }
    let project = &location.project;
    let id = id.to_string();
    if archived {
        let mut ids = column(db, project, location.stage)?;
        ids.retain(|item| item != &id);
        db.execute(
            "UPDATE tasks SET archived_at_ms = ?1, position = NULL WHERE id = ?2",
            params![now_ms()?, id],
        )?;
        rewrite(db, project, &[(location.stage, ids)])
    } else {
        let position = column(db, project, Stage::Backlog)?.len();
        db.execute("UPDATE tasks SET archived_at_ms = NULL, stage = 'backlog', position = ?1 WHERE id = ?2",
            params![slot(position)?, id])?;
        check_size(db, project, Stage::Backlog, position + 1)
    }
}

struct Destination {
    stage: Stage,
    column_id: Option<Uuid>,
    before: Option<Uuid>,
}

impl Activity {
    pub(super) fn release(&mut self, id: Uuid) {
        if self.focus == Some(id) {
            self.focus = None;
        }
    }

    fn activate(
        &mut self,
        db: &Connection,
        id: Uuid,
        confirmed: Option<Uuid>,
        next: i64,
    ) -> Result<()> {
        let old = self.focus.filter(|current| *current != id);
        if old != confirmed {
            return Err(if confirmed.is_some() {
                Error::StaleWorkspace
            } else {
                Error::FocusConflict
            });
        }
        let now = now_ms()?;
        if let Some(previous) = old {
            db.execute(
                "UPDATE tasks SET paused_at_ms = ?1 WHERE id = ?2",
                params![now, previous.to_string()],
            )?;
        }
        db.execute(
            "UPDATE tasks SET last_focus_rev = ?1, last_focus_at_ms = ?2, paused_at_ms = NULL WHERE id = ?3",
            params![next, now, id.to_string()],
        )?;
        self.focus = Some(id);
        Ok(())
    }

    fn move_card(
        &mut self,
        db: &Connection,
        next: i64,
        id: Uuid,
        location: Location,
        destination: Destination,
        confirmed: Option<Uuid>,
    ) -> Result<bool> {
        let Destination {
            stage,
            column_id,
            before,
        } = destination;
        let project = &location.project;
        let changed_column = workflow::place(db, project, id, stage, column_id, before)?;
        let key = id.to_string();
        let mut source = column(db, project, location.stage)?;
        let original = source
            .iter()
            .position(|item| item == &key)
            .ok_or(Error::InvalidMove)?;
        source.remove(original);
        if stage == location.stage {
            if insert_before(&mut source, &key, before)? == original {
                // A move between two columns in a single stage can leave the
                // underlying position intact while changing the board.
                return Ok(changed_column);
            }
            rewrite(db, project, &[(stage, source)])?;
        } else {
            let mut destination = column(db, project, stage)?;
            insert_before(&mut destination, &key, before)?;
            if stage.eligible() && !location.stage.eligible() {
                self.activate(db, id, confirmed, next)?;
            } else if !stage.eligible() {
                self.release(id);
            }
            rewrite(
                db,
                project,
                &[(location.stage, source), (stage, destination)],
            )?;
        }
        Ok(true)
    }
}

fn apply_task(
    db: &Connection,
    next: i64,
    activity: &mut Activity,
    action: TaskAction,
) -> Result<bool> {
    let capacity = workflow::Capacity::watch(db, &action)?;
    match action {
        TaskAction::GitLink {
            project_id,
            link,
            linked,
        } => super::git::link(db, project_id, link, linked)?,
        TaskAction::Retro { project_id, action } => {
            super::retrospectives::apply(db, project_id, action, next)?
        }
        TaskAction::Journal { project_id, action } => {
            super::journal::apply(db, project_id, action)?
        }
        TaskAction::Roadmap { project_id, action } => {
            super::roadmap::apply(db, project_id, action, next)?
        }
        TaskAction::ConfigureBoard {
            project_id,
            columns,
            ..
        } => workflow::configure(db, project_id, columns)?,
        TaskAction::SaveView { id, name, filters } => search::save(db, id, &name, filters)?,
        TaskAction::RemoveView { id } => search::remove(db, id)?,
        TaskAction::Add {
            project_id,
            details,
            ..
        } => add(db, project_id, details)?,
        TaskAction::Edit { id, details } => {
            details.validate()?;
            locate(db, id)?.require_open()?;
            db.execute(
                "UPDATE tasks SET title = ?1, description = ?2, kind = ?3, priority = ?4
                 WHERE id = ?5",
                params![
                    details.title.trim(),
                    details.description,
                    details.kind.code(),
                    details.priority.code(),
                    id.to_string()
                ],
            )?;
            search::set_labels(db, id, details.labels)?;
            planning::save(db, id, details.plan)?;
        }
        TaskAction::Archive { id, archived, .. } => {
            db.execute(
                "DELETE FROM task_columns WHERE task_id=?1",
                [id.to_string()],
            )?;
            archive(db, id, archived)?;
            if archived {
                db.execute(
                    "DELETE FROM task_cycles WHERE task_id=?1 AND completed_at_ms IS NULL",
                    [id.to_string()],
                )?;
                sprints::remove_from_plan(db, id, false)?;
            }
            activity.release(id);
        }
        TaskAction::Move {
            id,
            stage,
            column_id,
            before,
            confirm_focus,
            skip_pending,
            proceed_blocked,
            ..
        } => {
            let source = locate(db, id)?;
            source.require_open()?;
            let previous = source.stage;
            let changing_stage = stage != source.stage;
            if changing_stage && (stage.eligible() || stage == Stage::Done) {
                dependencies::guard(db, id, proceed_blocked)?;
            }
            if skip_pending && stage != Stage::Done {
                return Err(Error::InvalidMove);
            }
            let destination = Destination {
                stage,
                column_id,
                before,
            };
            if !activity.move_card(db, next, id, source, destination, confirm_focus)? {
                return Ok(false);
            }
            if changing_stage {
                checks::on_move(db, id, stage, skip_pending)?;
                super::cycles::transition(db, id, previous, stage, next)?;
                if stage == Stage::Done {
                    sprints::remove_from_plan(db, id, true)?;
                }
            }
        }
        TaskAction::SaveCheck {
            id,
            check_id,
            label,
        } => checks::save(db, id, check_id, &label)?,
        TaskAction::RemoveCheck { id, check_id } => checks::remove(db, id, check_id)?,
        TaskAction::SetCheck {
            id,
            check_id,
            status,
        } => checks::set_status(db, id, check_id, status)?,
        TaskAction::SetLinks { id, links } => dependencies::save(db, id, links)?,
        TaskAction::SetCriterion { id, index, met } => planning::mark(db, id, index, met)?,
        TaskAction::ApplyDefinition { id } => checks::apply_definition(db, id)?,
        TaskAction::Resume {
            id,
            confirm_focus,
            proceed_blocked,
        } => {
            let card = locate(db, id)?;
            card.require_open()?;
            if !card.stage.eligible() {
                return Err(Error::InvalidMove);
            }
            dependencies::guard(db, id, proceed_blocked)?;
            activity.activate(db, id, confirm_focus, next)?;
            db.execute(
                "UPDATE projects SET last_open_rev = ?1 WHERE id = ?2",
                params![next, card.project],
            )?;
        }
        TaskAction::DiscardDraft { id } => {
            if db.execute(
                "DELETE FROM note_drafts WHERE task_id = ?1",
                [id.to_string()],
            )? != 1
            {
                return Err(Error::StaleWorkspace);
            }
            if activity.editor.is_some_and(|editor| editor.id == id) {
                activity.editor = None;
            }
        }
    }
    if let Some(capacity) = capacity {
        capacity.check(db)?;
    }
    Ok(true)
}

impl Store {
    pub fn task_action(&mut self, change: Change, action: TaskAction) -> Result<Home> {
        self.mutate(change, |db, next, activity| {
            apply_task(db, next, activity, action)
        })?;
        self.home()
    }

    pub fn set_project_archived(
        &mut self,
        change: Change,
        id: Uuid,
        archived: bool,
    ) -> Result<Home> {
        self.mutate(change, |db, _, activity| {
            let key = id.to_string();
            let stamp = if archived { Some(now_ms()?) } else { None };
            if db.execute(
                "UPDATE projects SET archived_at_ms = ?1 WHERE id = ?2 AND (archived_at_ms IS NULL) = ?3",
                params![stamp, key, archived],
            )? != 1 { return Err(Error::StaleWorkspace); }
            if archived && let Some(focus) = activity.focus && locate(db, focus)?.project == key {
                activity.release(focus);
            }
            Ok(true)
        })?;
        self.home()
    }
}
