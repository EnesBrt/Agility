use std::collections::HashMap;

use rusqlite::{Connection, Row};

use crate::domain::{
    Check, CheckStatus, Fields, Kind, Note, Priority, Project, Result, Stage, Task,
};

#[derive(Default)]
pub(super) struct Projects {
    pub active: Vec<Project>,
    pub archived: Vec<Project>,
    pub resume_id: Option<String>,
}

fn note(row: &Row<'_>, start: usize) -> Result<Option<Note>> {
    let Some(at) = row.get(start)? else {
        return Ok(None);
    };
    Ok(Some(Note {
        at,
        fields: Fields {
            last_result: row.get(start + 1)?,
            next_action: row.get(start + 2)?,
            reference: row.get(start + 3)?,
        },
    }))
}

/// One committed picture for both views. Keep the ranking revision in Rust:
/// clock changes and JavaScript number rounding must not change the winner.
pub(super) fn projects(db: &Connection) -> Result<Projects> {
    let mut result = Projects::default();
    let mut retrospectives = super::retrospectives::load(db)?;
    let mut cycles = super::cycles::load(db)?;
    let mut git = super::git::load(db, false)?;
    let mut journals = super::journal::load(db)?;
    let mut releases = super::releases::load(db)?;
    let mut versions = super::roadmap::load(db)?;
    let mut boards = super::workflow::load(db)?;
    let mut links = super::dependencies::load(db)?;
    let mut plans = super::planning::load(db)?;
    let mut labels = super::search::labels(db)?;
    let mut sprints = super::sprints::load(db)?;
    let mut latest = 0;
    let mut definitions =
        db.prepare("SELECT label FROM project_checks WHERE project_id = ?1 ORDER BY position")?;
    let mut checks: HashMap<String, Vec<Check>> = HashMap::new();
    let mut checklist = db.prepare(
        "SELECT task_id, id, label, from_project, status FROM task_checks
         ORDER BY task_id, from_project DESC, position",
    )?;
    let mut check_rows = checklist.query([])?;
    while let Some(row) = check_rows.next()? {
        checks.entry(row.get(0)?).or_default().push(Check {
            id: row.get(1)?,
            label: row.get(2)?,
            from_project: row.get(3)?,
            status: CheckStatus::parse(&row.get::<_, String>(4)?)?,
        });
    }
    let mut headers = db.prepare(
        "SELECT id, code, name, goal, archived_at_ms IS NOT NULL,
            coalesce((SELECT since_ms FROM cycle_origins o WHERE o.project_id=projects.id),created_at_ms)
         FROM projects ORDER BY archived_at_ms DESC, last_open_rev DESC, id",
    )?;
    let mut cards = db.prepare(
        "SELECT t.id, t.number, t.title, t.description, t.kind, t.priority, t.stage,
                t.archived_at_ms IS NOT NULL, t.last_focus_at_ms, t.paused_at_ms, t.last_focus_rev,
                n.saved_at_ms, n.last_result, n.next_action, n.reference,
                d.drafted_at_ms, d.last_result, d.next_action, d.reference, t.checks_started,t.created_at_ms
         FROM tasks t LEFT JOIN resume_notes n ON t.id = n.task_id
                      LEFT JOIN note_drafts d ON t.id = d.task_id
         WHERE t.project_id = ?1
         ORDER BY t.archived_at_ms DESC,
            CASE t.stage WHEN 'backlog' THEN 0 WHEN 'ready' THEN 1
                         WHEN 'in_progress' THEN 2 WHEN 'testing' THEN 3 ELSE 4 END,
            t.position, t.number",
    )?;
    let mut rows = headers.query([])?;
    while let Some(row) = rows.next()? {
        let archived: bool = row.get(4)?;
        let id: String = row.get(0)?;
        let definition = definitions
            .query_map([&id], |row| row.get(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let custom = boards.columns.remove(&id);
        let configured = custom.is_some();
        let mut project = Project {
            retrospectives: retrospectives.remove(&id).unwrap_or_default(),
            cycles: cycles.remove(&id).unwrap_or_default(),
            tracking_since: row.get(5)?,
            git: git.remove(&id).unwrap_or_default(),
            journal: journals.remove(&id).unwrap_or_default(),
            versions: versions.remove(&id).unwrap_or_default(),
            columns: custom.unwrap_or_else(crate::domain::default_columns),
            sprints: sprints.remove(&id).unwrap_or_default(),
            id,
            definition,
            code: row.get(1)?,
            name: row.get(2)?,
            goal: row.get(3)?,
            open_count: 0,
            resume_id: None,
            tasks: Vec::new(),
        };
        let mut rank = 0;
        let mut items = cards.query([&project.id])?;
        while let Some(item) = items.next()? {
            let id: String = item.get(0)?;
            let task = Task {
                column_id: boards.placements.remove(&id),
                links: links.remove(&id).unwrap_or_default(),
                plan: plans.remove(&id).unwrap_or_default(),
                labels: labels.remove(&id).unwrap_or_default(),
                created_at: item.get(20)?,
                checks: checks.remove(&id).unwrap_or_default(),
                checks_started: item.get(19)?,
                id,
                code: format!("{}-{}", project.code, item.get::<_, i64>(1)?),
                title: item.get(2)?,
                description: item.get(3)?,
                kind: Kind::parse(&item.get::<_, String>(4)?)?,
                priority: Priority::parse(&item.get::<_, String>(5)?)?,
                stage: Stage::parse(&item.get::<_, String>(6)?)?,
                archived: item.get(7)?,
                last_active_at: item.get(8)?,
                paused_at: item.get(9)?,
                note: note(item, 11)?,
                draft: note(item, 15)?,
            };
            if !task.archived && task.stage != Stage::Done {
                project.open_count += 1;
                if task.stage.eligible() && !archived {
                    let activation = item.get::<_, i64>(10)?;
                    if activation > rank {
                        rank = activation;
                        project.resume_id = Some(task.id.clone());
                    }
                }
            }
            project.tasks.push(task);
        }
        for version in &mut project.versions {
            if let Some(release) = releases.remove(&version.id) {
                version.release = release;
            }
        }
        crate::domain::assess_releases(&mut project);
        project
            .versions
            .sort_by_key(|v| v.release.shipment.is_some());
        if configured {
            let order: HashMap<_, _> = project
                .columns
                .iter()
                .enumerate()
                .map(|(i, c)| (c.id.as_str(), i + 1))
                .collect();
            project.tasks.sort_by_cached_key(|t| {
                if t.archived {
                    return 0;
                }
                let extra = t.column_id.map(|id| id.to_string());
                order[extra.as_deref().unwrap_or_else(|| t.stage.code())]
            });
        }
        if archived {
            result.archived.push(project);
        } else {
            if rank > latest {
                latest = rank;
                result.resume_id.clone_from(&project.resume_id);
            }
            result.active.push(project);
        }
    }
    Ok(result)
}
