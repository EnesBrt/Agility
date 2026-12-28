use rusqlite::{Connection, params};
use std::collections::HashMap;
use uuid::Uuid;

use super::{
    roadmap::{active_project, owns_task},
    validate::{MAX_TIME, valid_id},
};
use crate::domain::{EntryInput, Error, JournalAction, JournalEntry, JournalKind, Result, now_ms};

pub(super) fn apply(db: &Connection, project_id: Uuid, action: JournalAction) -> Result<()> {
    let p = project_id.to_string();
    active_project(db, &p)?;
    let changed = match action {
        JournalAction::Save { id, entry } => {
            entry.validate()?;
            let task = entry.task_id.map(|t| t.to_string());
            if let Some(ref id) = task {
                owns_task(db, &p, id)?;
            }
            let now = now_ms()?;
            if let Some(id) = id {
                db.execute("UPDATE journal_entries SET task_id=?3,category=?4,title=?5,body=?6,updated_at_ms=?7 WHERE id=?1 AND project_id=?2",
                    params![id.to_string(),p,task,entry.category.code(),entry.title,entry.body,now])?
            } else {
                db.execute(
                    "INSERT INTO journal_entries VALUES (?1,?2,?3,?4,?5,?6,?7,?7)",
                    params![
                        Uuid::new_v4().to_string(),
                        p,
                        task,
                        entry.category.code(),
                        entry.title,
                        entry.body,
                        now
                    ],
                )?
            }
        }
        JournalAction::Remove { id } => db.execute(
            "DELETE FROM journal_entries WHERE id=?1 AND project_id=?2",
            [id.to_string(), p],
        )?,
    };
    if changed != 1 {
        return Err(Error::InvalidJournal);
    }
    Ok(())
}

pub(super) fn load(db: &Connection) -> Result<HashMap<String, Vec<JournalEntry>>> {
    let mut result: HashMap<String, Vec<JournalEntry>> = HashMap::new();
    let mut stmt=db.prepare("SELECT j.id,j.project_id,j.task_id,j.category,j.title,j.body,j.created_at_ms,j.updated_at_ms,t.project_id
         FROM journal_entries j LEFT JOIN tasks t ON t.id=j.task_id ORDER BY j.project_id,j.created_at_ms DESC,j.id")?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let project: String = row.get(1)?;
        let task: Option<String> = row.get(2)?;
        let created_at: i64 = row.get(6)?;
        let updated_at: i64 = row.get(7)?;
        let linked: Option<String> = row.get(8)?;
        if !valid_id(&id)
            || task.is_some() && linked.as_ref() != Some(&project)
            || !(1..=MAX_TIME).contains(&created_at)
            || !(1..=MAX_TIME).contains(&updated_at)
        {
            return Err(Error::InvalidWorkspace);
        }
        let entry = EntryInput {
            task_id: task
                .map(|t| t.parse())
                .transpose()
                .map_err(|_| Error::InvalidWorkspace)?,
            category: JournalKind::parse(&row.get::<_, String>(3)?)?,
            title: row.get(4)?,
            body: row.get(5)?,
        };
        entry.validate().map_err(|_| Error::InvalidWorkspace)?;
        result.entry(project).or_default().push(JournalEntry {
            id: id.parse().map_err(|_| Error::InvalidWorkspace)?,
            created_at,
            updated_at,
            entry,
        });
    }
    Ok(result)
}
