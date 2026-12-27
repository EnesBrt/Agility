use rusqlite::{Connection, Row};

use crate::domain::{Fields, Kind, Note, Priority, Project, Result, Stage, Task};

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
    let mut latest = 0;
    let mut headers = db.prepare(
        "SELECT id, code, name, goal, archived_at_ms IS NOT NULL
         FROM projects ORDER BY archived_at_ms DESC, last_open_rev DESC, id",
    )?;
    let mut cards = db.prepare(
        "SELECT t.id, t.number, t.title, t.description, t.kind, t.priority, t.stage,
                t.archived_at_ms IS NOT NULL, t.last_focus_at_ms, t.paused_at_ms, t.last_focus_rev,
                n.saved_at_ms, n.last_result, n.next_action, n.reference,
                d.drafted_at_ms, d.last_result, d.next_action, d.reference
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
        let mut project = Project {
            id: row.get(0)?,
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
            let task = Task {
                id: item.get(0)?,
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
